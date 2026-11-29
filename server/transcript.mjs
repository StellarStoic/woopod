// Podcasting 2.0 transcript parsing for the web player.
//
// The publisher's file is fetched by the Woopod resolver, never by the browser.  This keeps publisher
// CORS quirks out of the player and lets the same SSRF, redirect, timeout and byte limits protect every
// transcript source.  Parsers deliberately return plain text; the player builds DOM nodes and never
// treats transcript text as HTML.

const MIME_FORMATS = new Map([
    ["text/vtt", "vtt"], ["application/vtt", "vtt"],
    ["application/srt", "srt"], ["application/x-subrip", "srt"],
    ["text/srt", "srt"], ["text/x-srt", "srt"],
    ["application/json", "json"], ["application/json+transcript", "json"],
    ["text/plain", "text"], ["text/html", "html"], ["application/xhtml+xml", "html"],
]);

export function transcriptFormat(type, url = "") {
    const cleanType = String(type || "").split(";", 1)[0].trim().toLowerCase();
    if (MIME_FORMATS.has(cleanType)) return MIME_FORMATS.get(cleanType);
    if (cleanType) return null;
    const path = (() => { try { return new URL(url).pathname.toLowerCase(); } catch { return ""; } })();
    if (path.endsWith(".vtt")) return "vtt";
    if (path.endsWith(".srt")) return "srt";
    if (path.endsWith(".json")) return "json";
    if (path.endsWith(".html") || path.endsWith(".htm")) return "html";
    if (path.endsWith(".txt")) return "text";
    return null;
}

export function chooseTranscript(references, language = "") {
    const usable = (references || []).map(reference => ({
        ...reference,
        format: transcriptFormat(reference.type, reference.url),
    })).filter(reference => reference.url && reference.format);
    if (!usable.length) return null;
    const wanted = String(language || "").trim().toLowerCase().split("-", 1)[0];
    const candidates = wanted
        ? usable.filter(reference => String(reference.language || "").toLowerCase().split("-", 1)[0] === wanted)
        : usable;
    const pool = candidates.length ? candidates : usable;
    const rank = { vtt: 0, srt: 1, json: 2, text: 3, html: 4 };
    return [...pool].sort((a, b) => rank[a.format] - rank[b.format])[0];
}

function cleanText(value) {
    return String(value ?? "")
        .replace(/<br\s*\/?\s*>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, "&")
        .replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function seconds(value) {
    const match = /^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/.exec(String(value).trim());
    if (!match) return null;
    const hours = Number(match[1] || 0), minutes = Number(match[2]), secs = Number(match[3]);
    const millis = Number((match[4] || "").padEnd(3, "0"));
    if (minutes > 59 || secs > 59) return null;
    return hours * 3600 + minutes * 60 + secs + millis / 1000;
}

function parseCues(source) {
    const segments = [];
    const blocks = String(source).replace(/^\uFEFF/, "").replace(/\r/g, "").split(/\n{2,}/);
    for (const block of blocks) {
        const lines = block.split("\n").map(line => line.trimEnd());
        const timing = lines.findIndex(line => line.includes("-->"));
        if (timing < 0) continue;
        const [rawStart, rawEnd] = lines[timing].split("-->", 2);
        const start = seconds(rawStart), end = seconds(String(rawEnd).trim().split(/\s+/, 1)[0]);
        const text = cleanText(lines.slice(timing + 1).join("\n"));
        if (start === null || end === null || end < start || !text) continue;
        const voice = /^<v\s+([^>]+)>/i.exec(lines.slice(timing + 1).join("\n"));
        segments.push({ text, start, end, ...(voice ? { speaker: cleanText(voice[1]) } : {}) });
    }
    return segments;
}

function parseJson(source) {
    const value = JSON.parse(source);
    const rows = Array.isArray(value) ? value : value?.segments;
    if (!Array.isArray(rows)) throw new Error("This JSON transcript has no segments.");
    return rows.map(row => {
        const text = cleanText(row?.body ?? row?.text ?? row?.content);
        const start = Number(row?.startTime ?? row?.start ?? row?.start_time);
        const end = Number(row?.endTime ?? row?.end ?? row?.end_time);
        return {
            text,
            ...(Number.isFinite(start) && start >= 0 ? { start } : {}),
            ...(Number.isFinite(end) && end >= start ? { end } : {}),
            ...(row?.speaker ? { speaker: cleanText(row.speaker) } : {}),
        };
    }).filter(row => row.text);
}

function parseUntimed(source, html) {
    const prepared = html
        ? String(source).replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, " ")
            .replace(/<\/(?:p|div|li|h[1-6])\s*>/gi, "\n\n").replace(/<br\s*\/?\s*>/gi, "\n")
        : String(source);
    return cleanText(prepared).split(/\n{2,}/).map(text => ({ text: text.trim() })).filter(row => row.text);
}

export function parseTranscript(source, format) {
    let segments;
    if (format === "vtt" || format === "srt") segments = parseCues(source);
    else if (format === "json") segments = parseJson(source);
    else if (format === "html" || format === "text") segments = parseUntimed(source, format === "html");
    else throw new Error("This transcript format is not supported.");
    if (!segments.length) throw new Error("This transcript contains no readable text.");
    if (segments.length > 50_000) throw new Error("This transcript has too many sections for the web player.");
    return { segments, timed: segments.some(row => Number.isFinite(row.start)) };
}
