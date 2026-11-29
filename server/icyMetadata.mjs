// ICY METADATA — what the station is playing, read from inside its own audio stream.
//
// Icecast and Shoutcast interleave text with the audio: the server answers a request carrying
// `Icy-MetaData: 1` with an `icy-metaint` header, and from then on sends that many bytes of audio, then one
// length byte (multiplied by 16) and the metadata block, over and over. The block is a small string, usually
// `StreamTitle='Artist - Song';`, sometimes with more fields — SomaFM adds `StreamUrl=` with the cover.
//
// A page cannot read any of that itself: the stations send no CORS header, so domen.si is not allowed to
// look at the bytes, and an <audio> element decodes the audio and throws the text away. So this route does
// the reading server-side and answers JSON — it never relays audio, and it closes the connection as soon as
// the first non-empty block is in hand.
//
// Like the relay it replaces, it is a doorway to the open internet and therefore an SSRF-shaped hole, so
// every hop is checked: http/https only, a hostname, no credentials, no fragment, the name resolved through
// DNS-over-HTTPS here, every answer checked against the private/loopback/reserved ranges, and a redirect
// treated as a new decision rather than a continuation. Workers resolve the name again when they connect,
// so a DNS server that times its answers can still rebind; that is the same trade the feed resolver makes.

const ICY_TIMEOUT_MS = 8000;
const ICY_MAX_BYTES = 512 * 1024;
const ICY_MAX_REDIRECTS = 3;
const ICY_CACHE_SECONDS = 10;
const ICY_USER_AGENT = "woopod-icy-metadata/1.0 (+https://woopod.com)";

/** IPv4 ranges that are not the public internet. */
const ICY_V4_BLOCKS = [
    ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
    ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
    ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

function icyV4ToInt(address) {
    const parts = address.split(".");
    if (parts.length !== 4) return null;
    let value = 0;
    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part)) return null;
        const octet = Number(part);
        if (octet > 255) return null;
        value = value * 256 + octet;
    }
    return value;
}

function icyInV4Block(value, [base, bits]) {
    const baseValue = icyV4ToInt(base);
    const size = 2 ** (32 - bits);
    return Math.floor(value / size) === Math.floor(baseValue / size);
}

/** Is this IPv4 address anything other than a routable public one? */
export function isPrivateV4(address) {
    const value = icyV4ToInt(address);
    if (value === null) return true;                    // unparseable is not a destination
    return ICY_V4_BLOCKS.some(block => icyInV4Block(value, block));
}

function icyExpandV6(address) {
    const text = String(address).toLowerCase().split("%")[0];   // drop a zone id
    if (!text.includes(":")) return null;
    let head = text;
    const groups = [];
    if (text.includes("::")) {
        const [left, right] = text.split("::");
        const leftParts = left ? left.split(":") : [];
        const rightParts = right ? right.split(":") : [];
        const missing = 8 - leftParts.length - rightParts.length;
        if (missing < 0) return null;
        head = [...leftParts, ...Array(missing).fill("0"), ...rightParts].join(":");
    }
    const parts = head.split(":");
    if (parts.length !== 8) return null;
    for (const part of parts) {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        groups.push(parseInt(part, 16));
    }
    return groups;
}

/** Is this IPv6 address loopback, link-local, unique-local, multicast or otherwise not public? */
export function isPrivateV6(address) {
    const groups = icyExpandV6(address);
    if (!groups) return true;
    const first = groups[0];
    if (groups.every((group, index) => group === 0 || (index === 7 && group === 1))) return true;
    if (groups.every(group => group === 0)) return true;
    if ((first & 0xfe00) === 0xfc00) return true;        // fc00::/7 unique-local
    if ((first & 0xffc0) === 0xfe80) return true;        // fe80::/10 link-local
    if ((first & 0xff00) === 0xff00) return true;        // ff00::/8 multicast
    if (first === 0x2001 && groups[1] === 0x0db8) return true;   // 2001:db8::/32 documentation
    const mapped = groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff;
    if (mapped) {
        return isPrivateV4(`${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`);
    }
    const nat64 = first === 0x0064 && groups[1] === 0xff9b && groups.slice(2, 6).every(group => group === 0);
    if (nat64) {
        return isPrivateV4(`${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`);
    }
    return false;
}

export function isPrivateAddress(address) {
    const text = String(address || "").trim().toLowerCase();
    if (!text) return true;
    if (text.includes(":")) return isPrivateV6(text);
    return isPrivateV4(text);
}

/**
 * The requested stream, or the reason it is not one.
 *
 * `status` is what the caller answers: 400 for a request we will not look at, 403 for a destination we
 * will not reach — the first is a bug in the caller, the second is a refusal.
 */
export function icyParseTarget(raw) {
    const value = String(raw || "").trim();
    if (!value) return { ok: false, status: 400, reason: "a stream address is required" };
    if (value.length > 2048) return { ok: false, status: 400, reason: "that address is too long" };
    let url;
    try {
        url = new URL(value);
    } catch {
        return { ok: false, status: 400, reason: "that is not a URL" };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        return { ok: false, status: 400, reason: "only http and https streams are read" };
    }
    if (!url.hostname) return { ok: false, status: 400, reason: "the address has no host" };
    if (url.username || url.password) return { ok: false, status: 403, reason: "an address with credentials is not read" };
    if (url.hash) return { ok: false, status: 400, reason: "the address carries a fragment, which never reaches a server" };
    return { ok: true, url };
}

/** DNS-over-HTTPS, because a Worker cannot call a resolver directly. */
async function icyResolveWithDoh(host, { fetchImpl }) {
    const answers = [];
    for (const type of ["A", "AAAA"]) {
        const address = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`;
        let response;
        try {
            response = await fetchImpl(address, { headers: { accept: "application/dns-json" } });
        } catch {
            throw Object.assign(new Error("the name lookup did not complete"), { kind: "dns" });
        }
        if (!response.ok) throw Object.assign(new Error(`the name lookup answered ${response.status}`), { kind: "dns" });
        const body = await response.json().catch(() => null);
        for (const record of body?.Answer || []) {
            if (record?.type === 1 || record?.type === 28) answers.push(String(record.data || "").trim());
        }
    }
    return answers.filter(Boolean);
}

/* ------------------------------------------------------------------ the block ------------------------ */

/**
 * `StreamTitle='Artist - Song';StreamUrl='https://…';` → an object.
 *
 * The block is padded with NUL bytes to a multiple of 16, so they are cut first. Values are single-quoted
 * and ICY has no escape for a quote inside one: a station whose artist contains an apostrophe sends a block
 * that a strict parser truncates, and nothing can be done about that here — the truncated text is still
 * better than nothing, so the pattern stops at the first quote and the rest is left unparsed.
 */
export function icyFields(raw) {
    const text = String(raw || "").replace(/\0+$/g, "").trim();
    const fields = {};
    for (const match of text.matchAll(/([A-Za-z][A-Za-z0-9_]*)='([^']*)'/g)) {
        fields[match[1]] = match[2].trim();
    }
    return fields;
}

/**
 * "Artist - Song" → both halves, or just a song when there is no separator to trust.
 *
 * Stations differ: SomaFM sends `Thomas Lemmer - Faith`, WALM sends `June In January by Nelson Riddle -
 * Classic Vinyl on walmradio.com`, RTV sends `KINGS OF LEON - PYRO`. So the split takes the LAST separator
 * from the recognised set (hyphen, en dash, em dash) and leaves the two sides as they are, because guessing
 * which side is the artist in `Song - Station name` is not something a parser should do silently.
 */
export function splitIcyTitle(value) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text) return { artist: null, song: null };
    const separators = /\s+[-–—]\s+/g;
    let index = -1;
    let length = 0;
    for (const match of text.matchAll(separators)) {
        index = match.index;
        length = match[0].length;
    }
    if (index <= 0) return { artist: null, song: text };
    const artist = text.slice(0, index).trim();
    const song = text.slice(index + length).trim();
    if (!artist || !song) return { artist: null, song: text };
    return { artist, song };
}

/** A field that is a picture rather than a name — SomaFM's `StreamUrl` is the station logo. */
export function icyArtwork(fields) {
    for (const key of ["StreamUrl", "StreamURL", "Cover", "CoverArt", "artwork", "picture"]) {
        const value = fields?.[key];
        if (typeof value === "string" && /^https?:\/\//i.test(value) && /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(value)) {
            return value;
        }
    }
    return null;
}

/* ------------------------------------------------------------------ the de-interleaver --------------- */

/**
 * A state machine that eats the interleaved stream and hands back the first non-empty metadata block.
 *
 * Kept apart from the network on purpose: the awkward part is that a chunk can end anywhere — inside the
 * audio run, on the length byte, or halfway through the block — and that is worth testing with byte
 * sequences rather than against a live station. `push(chunk)` returns `{block}` the moment a block is whole;
 * an empty block (length byte 0, which stations send when nothing changed) is skipped and the reader keeps
 * counting towards the next one.
 */
export function createIcyReader(metaint) {
    const interval = Number(metaint);
    if (!Number.isFinite(interval) || interval <= 0) throw new Error("createIcyReader needs a positive metaint");
    let buffer = new Uint8Array(0);
    let audioSeen = 0;
    let blockLength = -1;
    let bytesRead = 0;
    let blocksSeen = 0;

    const append = (chunk) => {
        const next = new Uint8Array(buffer.length + chunk.length);
        next.set(buffer, 0);
        next.set(chunk, buffer.length);
        buffer = next;
    };

    return {
        get bytesRead() {
            return bytesRead;
        },
        get blocksSeen() {
            return blocksSeen;
        },
        /** Audio bytes consumed so far — the offset at which the block started is interval + 1. */
        get audioSeen() {
            return audioSeen;
        },
        push(chunk) {
            if (chunk && chunk.length) {
                bytesRead += chunk.length;
                append(chunk);
            }
            while (true) {
                if (blockLength < 0) {
                    if (audioSeen < interval) {
                        const take = Math.min(interval - audioSeen, buffer.length);
                        if (take <= 0) return { block: null };
                        buffer = buffer.subarray(take);
                        audioSeen += take;
                        if (audioSeen < interval) return { block: null };
                    }
                    if (buffer.length < 1) return { block: null };
                    blockLength = buffer[0] * 16;
                    buffer = buffer.subarray(1);
                }
                if (buffer.length < blockLength) return { block: null };
                const slice = buffer.subarray(0, blockLength);
                buffer = buffer.subarray(blockLength);
                blockLength = -1;
                audioSeen = 0;
                blocksSeen += 1;
                const text = new TextDecoder("utf-8", { fatal: false }).decode(slice);
                if (text.replace(/\0+$/g, "").trim()) return { block: text };
                // an empty block means "no change": keep reading towards the next one
            }
        },
    };
}

/* ------------------------------------------------------------------ the fetch ------------------------ */

/**
 * Fetch just enough of a stream to read one metadata block, then let go of it.
 *
 * Returns everything a reader wants, including what the station said about itself in the response headers
 * (`icy-name`, `icy-genre`, `icy-br`, …) and the raw block exactly as it arrived — the page shows the pretty
 * version and the technical one side by side, and the technical one must not be a re-rendering of the pretty
 * one.
 */
export async function readIcyMetadata(target, { fetchImpl = (...args) => fetch(...args), resolveHost = icyResolveWithDoh, timeoutMs = ICY_TIMEOUT_MS, maxBytes = ICY_MAX_BYTES } = {}) {
    const started = Date.now();
    const deadline = started + timeoutMs;
    const result = {
        ok: false,
        url: target.toString(),
        reason: null,
        status: 0,
        contentType: null,
        server: null,
        metaint: 0,
        icy: {},
        raw: null,
        fields: {},
        title: null,
        artist: null,
        song: null,
        artwork: null,
        bytesRead: 0,
        blocksSeen: 0,
        elapsedMs: 0,
    };

    let current = target;
    let upstream = null;
    for (let hop = 0; hop <= ICY_MAX_REDIRECTS; hop++) {
        const host = current.hostname.toLowerCase().replace(/^\[|\]$/g, "");
        const literal = /^[\d.]+$/.test(host) || host.includes(":");
        let addresses;
        if (literal) {
            addresses = [host];
        } else {
            try {
                addresses = await resolveHost(host, { fetchImpl });
            } catch (error) {
                result.reason = "dns-error";
                result.detail = `${host}: ${error.message}`;
                result.elapsedMs = Date.now() - started;
                return result;
            }
            if (!addresses.length) {
                result.reason = "dns-error";
                result.detail = `${host} has no address`;
                result.elapsedMs = Date.now() - started;
                return result;
            }
        }
        const refused = addresses.find(isPrivateAddress);
        if (refused) {
            result.reason = "forbidden-destination";
            result.detail = literal ? `${host} is not a public address` : `${host} resolves to ${refused}`;
            result.elapsedMs = Date.now() - started;
            return result;
        }

        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
        try {
            upstream = await fetchImpl(current.toString(), {
                method: "GET",
                redirect: "manual",
                headers: { "icy-metadata": "1", "user-agent": ICY_USER_AGENT, accept: "*/*" },
                signal: controller?.signal,
            });
        } catch (error) {
            const aborted = error?.name === "AbortError";
            result.reason = aborted ? "timeout" : "unreachable";
            result.detail = aborted
                ? `${host} did not answer within ${Math.round(timeoutMs / 1000)} seconds`
                : `${host} could not be reached`;
            result.elapsedMs = Date.now() - started;
            return result;
        } finally {
            if (timer) clearTimeout(timer);
        }

        if ([301, 302, 303, 307, 308].includes(upstream.status)) {
            const location = upstream.headers.get("location");
            if (upstream.body) { try { await upstream.body.cancel(); } catch { /* already gone */ } }
            if (!location) {
                result.reason = "unreachable";
                result.detail = `${host} redirected without a destination`;
                result.elapsedMs = Date.now() - started;
                return result;
            }
            const next = icyParseTarget(new URL(location, current).toString());
            if (!next.ok) {
                result.reason = "forbidden-destination";
                result.detail = `a redirect to ${next.reason}`;
                result.elapsedMs = Date.now() - started;
                return result;
            }
            current = next.url;
            continue;
        }
        break;
    }
    if (!upstream) {
        result.reason = "unreachable";
        result.detail = "too many redirects";
        result.elapsedMs = Date.now() - started;
        return result;
    }

    result.status = upstream.status;
    result.contentType = upstream.headers.get("content-type");
    result.server = upstream.headers.get("server");
    result.metaint = Number(upstream.headers.get("icy-metaint") || 0) || 0;
    result.url = current.toString();
    for (const [header, key] of [["icy-name", "name"], ["icy-genre", "genre"], ["icy-br", "br"], ["icy-url", "url"],
        ["icy-description", "description"], ["icy-pub", "pub"], ["icy-notice1", "notice"]]) {
        const value = upstream.headers.get(header);
        if (value) result.icy[key] = value;
    }

    if (!upstream.ok) {
        if (upstream.body) { try { await upstream.body.cancel(); } catch { /* already gone */ } }
        result.reason = "upstream-status";
        result.detail = `the station answered HTTP ${upstream.status}`;
        result.elapsedMs = Date.now() - started;
        return result;
    }
    if (!result.metaint || !upstream.body) {
        if (upstream.body) { try { await upstream.body.cancel(); } catch { /* already gone */ } }
        result.reason = "no-icy-metadata";
        result.detail = result.metaint
            ? "the station sent no body"
            : "the station did not offer icy-metaint, so it publishes no in-stream metadata";
        result.elapsedMs = Date.now() - started;
        return result;
    }

    const reader = upstream.body.getReader();
    const machine = createIcyReader(result.metaint);
    let block = null;
    try {
        while (!block) {
            if (Date.now() > deadline) {
                result.reason = "timeout";
                result.detail = `no metadata block within ${Math.round(timeoutMs / 1000)} seconds`;
                break;
            }
            const { value, done } = await reader.read();
            if (done) break;
            const step = machine.push(value);
            if (step.block) block = step.block;
            if (machine.bytesRead > maxBytes) {
                result.reason = "no-icy-metadata";
                result.detail = `gave up after ${machine.bytesRead} bytes without a metadata block`;
                break;
            }
        }
    } catch (error) {
        result.reason = "unreachable";
        result.detail = `the stream stopped: ${error?.message || error}`;
    } finally {
        try { await reader.cancel(); } catch { /* the stream is going away anyway */ }
    }

    result.bytesRead = machine.bytesRead;
    result.blocksSeen = machine.blocksSeen;
    result.elapsedMs = Date.now() - started;

    if (!block) {
        if (!result.reason) {
            result.reason = "no-icy-metadata";
            result.detail = "the stream ended before a metadata block arrived";
        }
        return result;
    }

    result.raw = block;
    result.fields = icyFields(block);
    result.title = result.fields.StreamTitle || null;
    const split = splitIcyTitle(result.title);
    result.artist = split.artist;
    result.song = split.song;
    result.artwork = icyArtwork(result.fields);
    result.ok = Boolean(result.title);
    if (!result.ok) {
        result.reason = "empty-block";
        result.detail = "the metadata block carried no StreamTitle";
    }
    return result;
}

/* ------------------------------------------------------------------ the route ------------------------ */

function icyJson(payload, status = 200, extraHeaders = {}) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: {
            "content-type": "application/json; charset=utf-8",
            // public data about a public stream, and the answer only lives for a few seconds
            "cache-control": `public, max-age=${ICY_CACHE_SECONDS}`,
            "access-control-allow-origin": "*",
            "x-content-type-options": "nosniff",
            ...extraHeaders,
        },
    });
}

/**
 * Answer `GET /api/v1/icy?u=<percent-encoded stream>`, or null when this is not that address.
 *
 * Cached for ICY_CACHE_SECONDS on the whole address: the same station asked for by a hundred visitors in the
 * same ten seconds costs one upstream connection, which also keeps us a polite client of a station that is
 * giving its bandwidth away for free.
 */
export async function icyEndpoint(request, { fetchImpl = (...args) => fetch(...args), resolveHost = icyResolveWithDoh } = {}) {
    const url = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") {
        return icyJson({ ok: false, reason: "method", detail: "only GET and HEAD are allowed" }, 405, { allow: "GET, HEAD" });
    }

    const cache = typeof caches !== "undefined" ? caches.default : null;
    const cacheKey = new Request(url.toString(), { method: "GET" });
    if (cache) {
        const hit = await cache.match(cacheKey);
        if (hit) {
            const headers = new Headers(hit.headers);
            headers.set("x-icy-cache", "hit");
            return new Response(request.method === "HEAD" ? null : hit.body, { status: hit.status, headers });
        }
    }

    const target = icyParseTarget(url.searchParams.get("u"));
    if (!target.ok) {
        return icyJson({ ok: false, reason: "bad-request", detail: target.reason }, target.status);
    }

    const result = await readIcyMetadata(target.url, { fetchImpl, resolveHost });
    const status = result.reason === "forbidden-destination" ? 403
        : result.reason === "unreachable" ? 502
        : result.reason === "timeout" ? 504
        : 200;
    const response = icyJson(result, status, { "x-icy-cache": "miss" });
    if (cache && status === 200) {
        try { await cache.put(cacheKey, response.clone()); } catch { /* a cache miss is not an error */ }
    }
    if (request.method === "HEAD") return new Response(null, { status: response.status, headers: response.headers });
    return response;
}

export { ICY_TIMEOUT_MS, ICY_MAX_BYTES, ICY_CACHE_SECONDS };
