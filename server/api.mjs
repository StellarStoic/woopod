import { admissionEndpoint } from './admission.mjs';
import { parseChapters } from "./chapters.mjs";
// Same-origin resolvers for the browser pages: /api/v1/clip and /api/v1/show.
//
// The pages already speak this: `player/player.mjs` asks for one episode, `show/show.mjs` asks for a
// podcast and builds its own /p links from what comes back. Both are same-origin GETs, so this refuses
// a request that arrives from anywhere else — an open resolver would be a free proxy for anyone.
//
// The response shapes are the pages' contract, not a proposal:
//
//   clip  {title, podcast, audio, artwork?, episodeNumber?, summary?, date?, feed?, hasTranscript}
//         `title` and `podcast` are required by the player; a failure answers {error} with a status,
//         and `resolverError()` in player/core.mjs shows that text and keeps the feed link on screen.
//
//   show  {title, description?, artwork?, podcastGuid?, feed, episodes:[
//            {title, description?, date?, number?, identitySource:'eg'|'ea'|'eu', identity}]}
//         an item without a usable identity is returned without one, and the page then says that the
//         episode cannot be opened rather than inventing a link.
//
//   transcript {format, language?, timed, segments:[{text, start?, end?, speaker?}]}
//         Publisher transcript content is normalized to plain text; the page never receives HTML.
//
// All feed reading goes through `safeFetch` in resolver.mjs, so the protections are identical to the
// share-card path: https only, no credentials, no unusual port, no private/numeric/.onion host, at most
// three redirects with each hop revalidated, a byte cap, a timeout, and no entity expansion.

import { matchEpisode, parseFeed, queryUsable, safeFetch, targetRefused } from "./resolver.mjs";
import { rateLimit, searchEndpoint, categoryEndpoint, guidEndpoint, episodeByGuidEndpoint, discoverEndpoint, feedIdByUrl, PI_TIMEOUT_MS } from "./podcastindex.mjs";
import { chooseTranscript, parseTranscript } from "./transcript.mjs";
import { icyEndpoint } from "./icyMetadata.mjs";

export const API_CACHE_SECONDS = 300;
const MAX_EPISODES = 300;
const TEXT_LIMIT = 600;
const TRANSCRIPT_MAX_BYTES = 8_000_000;
const TRANSCRIPT_RESPONSE_MAX_BYTES = 4_000_000;

// The apex and the player origin: both serve the pages that call these resolvers.
const SITE_ORIGIN = "https://woopod.com";
const PLAYER_SITE_ORIGIN = "https://play.woopod.com";

const stripMarkup = value => String(value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const cut = (value, limit = TEXT_LIMIT) => {
    const text = stripMarkup(value);
    const points = Array.from(text);
    return points.length > limit ? points.slice(0, limit - 1).join("") + "…" : text;
};

/** An ISO date, because the page prints whatever it is given. */
export function dateOf(raw) {
    const text = stripMarkup(raw);
    if (!text) return null;
    const parsed = new Date(text);
    if (Number.isNaN(parsed.valueOf())) return text.slice(0, 40);
    return parsed.toISOString().slice(0, 10);
}

/**
 * The show, in the shape show.mjs renders.
 *
 * Identity per episode follows the app: the publisher's RSS `guid` first, then an Atom `id`, then the
 * enclosure. `number` is `itunes:episode` when the feed states one — the page otherwise counts the rows
 * itself, which is honest for a feed that has no numbers.
 */
export function showFromFeed(parsed, finalUrl, offset = 0) {
    const episodes = [];
    for (const item of parsed.items.slice(offset, offset + MAX_EPISODES)) {
        const identity = item.guid
            ? { identitySource: "eg", identity: item.guid }
            : item.atomId
                ? { identitySource: "ea", identity: item.atomId }
                : item.enclosure
                    ? { identitySource: "eu", identity: item.enclosure }
                    : null;
        const episode = {
            title: cut(item.title, 300),
            description: item.summary ? stripMarkup(item.summary) : null,
            descriptionHtml: item.summary || null,
            date: dateOf(item.date),
            number: item.episodeNumber ? stripMarkup(item.episodeNumber).slice(0, 20) : null,
            ...(identity || {}),
        };
        episodes.push(episode);
    }
    return {
        title: cut(parsed.channelTitle, 300) || "Podcast",
        description: parsed.channelDescription ? stripMarkup(parsed.channelDescription) : null,
        descriptionHtml: parsed.channelDescription || null,
        artwork: parsed.channelImage || null,
        podcastGuid: parsed.podcastGuid || null,
        feed: finalUrl,
        episodes,
        total: parsed.items.length,
        nextOffset: offset + episodes.length < parsed.items.length ? offset + episodes.length : null,
    };
}

/**
 * Is this request coming from the site itself?
 *
 * A browser sends `Origin` on a cross-origin fetch and usually omits it on a same-origin GET, so a
 * missing `Origin` is allowed and a present one must be ours. The player also sends
 * `referrerPolicy: no-referrer`, which is why the decision cannot rest on `Referer`.
 */
export function originAllowed(request) {
    const origin = request.headers.get("origin");
    if (!origin) return true;                       // a same-origin GET sends none
    try {
        const url = new URL(origin);
        const value = `${url.protocol}//${url.host}`;
        return value === SITE_ORIGIN || value === PLAYER_SITE_ORIGIN;
    } catch {
        return false;
    }
}

const json = (body, status = 200, extraHeaders = {}) => new Response(JSON.stringify(body), {
    status,
    headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": `public, max-age=${API_CACHE_SECONDS}`,
        "x-content-type-options": "nosniff",
        ...extraHeaders,
    },
});

const failure = (message, status) => new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
    },
});

function locatorProblem(searchParams, { needsIdentity = false } = {}) {
    if (!queryUsable(searchParams)) return "This link is too long or repeats a value.";
    const feed = searchParams.get("f");
    if (!feed) return "This link needs one podcast feed.";
    const refused = targetRefused(feed);
    if (refused) return `That feed address cannot be read: ${refused}.`;
    if (needsIdentity && ["eg", "ea", "eu"].filter(key => searchParams.get(key)).length !== 1) {
        return "This link needs exactly one episode identity (eg, ea or eu).";
    }
    return null;
}

async function readFeed(searchParams, fetchImpl) {
    const feed = searchParams.get("f");
    let answer;
    try {
        answer = await (fetchImpl || safeFetch)(feed);
    } catch (error) {
        const code = error?.code;
        if (code === "too_large") throw Object.assign(new Error("This feed is too large for the web player. Open the original feed instead."), { status: 422, code: "too_large" });
        if (code === "forbidden_target") throw Object.assign(new Error("That feed address cannot be read."), { status: 400 });
        if (code === "unreachable") throw Object.assign(new Error("The podcast feed could not be reached. Try again, or open the feed link."), { status: 502 });
        if (code === "bad_redirect") throw Object.assign(new Error("The podcast feed redirected somewhere unusable."), { status: 502 });
        if (code === "bad_status") throw Object.assign(new Error("The podcast feed answered with an error."), { status: 502 });
        throw Object.assign(new Error("The podcast feed could not be read."), { status: 502 });
    }
    return { body: answer.body, finalUrl: answer.finalUrl, parsed: parseFeed(answer.body) };
}

/** GET /api/v1/show?f=… — the podcast and its episodes. */
export async function showEndpoint(searchParams, { fetchImpl } = {}) {
    const problem = locatorProblem(searchParams);
    if (problem) return failure(problem, 400);
    const rawOffset = searchParams.get("offset");
    if (rawOffset !== null && (!/^(?:0|[1-9][0-9]{0,6})$/.test(rawOffset))) return failure("Invalid episode offset.", 400);
    const offset = rawOffset === null ? 0 : Number(rawOffset);
    let read;
    try {
        read = await readFeed(searchParams, fetchImpl);
    } catch (error) {
        return failure(error.message, error.status || 502);
    }
    const show = showFromFeed(read.parsed, read.finalUrl, offset);
    if (!show.total) return failure("This feed has no episodes to show.", 422);
    return json(show);
}

/** GET /api/v1/clip?f=…&eg|ea|eu=… — one episode, by the locator the app shares. */
export async function clipEndpoint(searchParams, { fetchImpl, env = {} } = {}) {
    const problem = locatorProblem(searchParams, { needsIdentity: true });
    if (problem) return failure(problem, 400);

    const guid = searchParams.get("eg");
    let read;
    try {
        read = await readFeed(searchParams, fetchImpl);
    } catch (error) {
        if (error?.code === "too_large" && guid && env.PI_API_KEY && env.PI_API_SECRET) {
            const fromIndex = await episodeByGuid(new URLSearchParams({ guid }), searchParams.get("f"), { env, fetchImpl });
            if (fromIndex) return json(fromIndex);
        }
        return failure(error.message, error.status || 502);
    }
    let episode = matchEpisode(read.parsed, read.finalUrl, {
        guid,
        atomId: searchParams.get("ea"),
        enclosure: searchParams.get("eu"),
        claimedPodcast: searchParams.get("pg"),
    });
    if (!episode && guid && env.PI_API_KEY && env.PI_API_SECRET) {
        const fromIndex = await episodeByGuid(new URLSearchParams({ guid }), searchParams.get("f"), { env, fetchImpl });
        if (fromIndex) return json(fromIndex);
    }
    if (!episode) {
        return failure("That episode is not in this feed. You can still open the feed below.", 404);
    }
    if (!episode.audio) {
        return failure("This episode names no audio file in its feed.", 422);
    }
    return json({
        title: episode.title || "Episode",
        podcast: episode.podcast || "Podcast",
        audio: episode.audio,
        artwork: episode.artwork || null,
        episodeNumber: episode.episodeNumber || null,
        summary: episode.summary || null,
        descriptionHtml: episode.descriptionHtml || null,
        feed: episode.feed || null,
        hasTranscript: Boolean(chooseTranscript(episode.transcripts)),
        hasChapters: Boolean(episode.chaptersUrl),
    });
}

/** Publisher JSON chapters, fetched through the same bounded public-destination resolver. */
export async function chaptersEndpoint(searchParams, { fetchImpl, chaptersFetchImpl } = {}) {
    const problem = locatorProblem(searchParams, { needsIdentity: true });
    if(problem) return failure(problem, 400);
    try {
        const read = await readFeed(searchParams, fetchImpl);
        const episode = matchEpisode(read.parsed, read.finalUrl, {
            guid: searchParams.get("eg"), atomId: searchParams.get("ea"), enclosure: searchParams.get("eu"), claimedPodcast: searchParams.get("pg")
        });
        if(!episode?.chaptersUrl) return failure("This episode does not publish chapters.", 404);
        const address = new URL(episode.chaptersUrl, read.finalUrl).href;
        if(targetRefused(address)) return failure("That chapter address cannot be read.", 422);
        const source = await (chaptersFetchImpl || safeFetch)(address, {maxBytes: 2_000_000});
        return json({chapters: parseChapters(source.body)});
    } catch { return failure("The publisher chapters could not be loaded.", 502); }
}

/** GET /api/v1/transcript?f=…&eg|ea|eu=… — publisher transcript as safe plain-text segments. */
export async function transcriptEndpoint(searchParams, { fetchImpl, transcriptFetchImpl, env = {} } = {}) {
    const problem = locatorProblem(searchParams, { needsIdentity: true });
    if (problem) return failure(problem, 400);
    const guid = searchParams.get("eg");
    let episode;
    try {
        const read = await readFeed(searchParams, fetchImpl);
        episode = matchEpisode(read.parsed, read.finalUrl, {
            guid,
            atomId: searchParams.get("ea"), enclosure: searchParams.get("eu"),
            claimedPodcast: searchParams.get("pg"),
        });
    } catch (error) {
        if (error?.code !== "too_large" || !guid || !env.PI_API_KEY || !env.PI_API_SECRET) {
            return failure(error.message, error.status || 502);
        }
    }
    if (!episode && guid && env.PI_API_KEY && env.PI_API_SECRET) {
        episode = await episodeByGuid(new URLSearchParams({ guid }), searchParams.get("f"), { env, fetchImpl });
    }
    if (!episode) return failure("That episode is not in this feed.", 404);
    const reference = chooseTranscript(episode.transcripts, searchParams.get("lang"));
    if (!reference) return failure("This episode does not publish a supported transcript.", 404);
    if (targetRefused(reference.url)) return failure("That transcript address cannot be read.", 422);

    let source;
    try {
        const answer = await (transcriptFetchImpl || safeFetch)(reference.url, { maxBytes: TRANSCRIPT_MAX_BYTES });
        source = answer.body;
    } catch (error) {
        const message = error?.code === "too_large" ? "This transcript is too large for the web player."
            : "The publisher transcript could not be reached.";
        return failure(message, error?.code === "too_large" ? 422 : 502);
    }
    try {
        const parsed = parseTranscript(source, reference.format);
        const body = {
            format: reference.format,
            language: reference.language || null,
            timed: parsed.timed,
            segments: parsed.segments,
        };
        if (new TextEncoder().encode(JSON.stringify(body)).length > TRANSCRIPT_RESPONSE_MAX_BYTES) {
            return failure("This transcript is too large for the web player.", 422);
        }
        return json(body);
    } catch (error) {
        return failure(error?.message || "This transcript could not be read.", 422);
    }
}

async function episodeByGuid(searchParams, requestedFeed, { env, fetchImpl }) {
    let response = await episodeByGuidEndpoint(searchParams, { env, fetchImpl, timeoutMs: PI_TIMEOUT_MS });
    // the provider wants the feed id beside the guid; a shared link carries the feed URL instead, so ask
    // for the id once and try again rather than reporting a rejection the reader cannot act on
    if (!response.ok && requestedFeed && !searchParams.get("feedid")) {
        const feedId = await feedIdByUrl(requestedFeed, { env, fetchImpl, timeoutMs: PI_TIMEOUT_MS });
        if (feedId) {
            const withId = new URLSearchParams(searchParams);
            withId.set("feedid", String(feedId));
            const retry = await episodeByGuidEndpoint(withId, { env, fetchImpl, timeoutMs: PI_TIMEOUT_MS });
            if (retry.ok) response = retry;
        }
    }
    if (!response.ok) return null;
    const payload = await response.json().catch(() => null);
    const mapped = payload?.episode;
    if (!mapped) return null;
    if (mapped.feedUrl && mapped.feedUrl !== requestedFeed) return null;
    return {
        title: mapped.title || null,
        podcast: mapped.feedTitle || null,
        artwork: mapped.artwork || null,
        audio: mapped.audioUrl || null,
        summary: mapped.description || null,
        descriptionHtml: mapped.description || null,
        episodeNumber: mapped.episodeNumber || null,
        feed: mapped.feedUrl || null,
        transcripts: mapped.transcriptUrl ? [{ url: mapped.transcriptUrl, type: "" }] : [],
        hasChapters: Boolean(mapped.chaptersUrl),
        chaptersUrl: mapped.chaptersUrl || null,
        hasTranscript: Boolean(chooseTranscript(mapped.transcriptUrl ? [{ url: mapped.transcriptUrl, type: "" }] : [])),
    };
}

// Jamendo may omit the slash before the query. URL.href adds it for Android's image filter.
function jamendoArtwork(raw, clientId) {
    if (typeof raw !== "string" || !raw || raw.includes(clientId)) return "";
    try {
        const url = new URL(raw);
        if (url.protocol !== "https:" || url.port || url.username || url.password ||
            !/^(?:usercontent\.jamendo\.com|[a-z0-9-]+\.imgjam\.com)$/.test(url.hostname)) return "";
        for (const [key, value] of url.searchParams) {
            if (/^client_(id|secret)$/i.test(key) || value.includes(clientId)) return "";
        }
        return url.href;
    } catch { return ""; }
}

function jamendoLicense(raw) {
    if (typeof raw !== "string") return null;
    try {
        const url = new URL(raw);
        if (!/^https?:$/.test(url.protocol) || url.host !== "creativecommons.org" ||
            url.username || url.password ||
            !/^\/(?:licenses\/by(?:-nc)?(?:-sa|-nd)?|publicdomain\/zero)\/[1-4]\.0\/(?:[a-z]{2}\/)?$/.test(url.pathname)) return null;
        return "https://creativecommons.org" + url.pathname;
    } catch { return null; }
}

function jamendoDetails(row) {
    const details = {};
    if (/^[1-9]\d{0,14}$/.test(String(row.artist_id))) details.artistId = String(row.artist_id);
    if (typeof row.album_name === "string" && row.album_name.trim()) details.album = row.album_name.trim().slice(0,300);
    if (/^\d{4}-\d{2}-\d{2}$/.test(row.releasedate)) details.released = row.releasedate;
    const listed = Array.isArray(row.licenses) ? row.licenses : Object.values(row.licenses || {});
    const licenses = [...new Set([row.license_ccurl, ...listed.map(l => typeof l === "string" ? l : l?.license_ccurl)]
        .map(jamendoLicense).filter(Boolean))];
    if (licenses.length) details.licenses = licenses;
    return details;
}

function jamendoWebsite(raw, clientId) {
    if (typeof raw !== "string" || raw.includes(clientId)) return "";
    try {
        const url = new URL(raw);
        if (url.protocol !== "https:" || url.port || url.username || url.password ||
            !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) || /\.(local|internal|localhost|onion)$/.test(url.hostname)) return "";
        for (const [k,v] of url.searchParams) if (/^client_(id|secret)$/i.test(k) || v.includes(clientId)) return "";
        return url.href;
    } catch { return ""; }
}

// Forward only a provider-supplied licensed stream for this track. Never request media here.
function jamendoPlayback(row, id, clientId) {
    if (typeof row.audio !== "string" || !row.audio || row.audio.includes(clientId)) return {};
    try {
        const license = jamendoLicense(row.license_ccurl);
        if (!license) return {};
        const url = new URL(row.audio);
        if (!/^[a-z0-9-]+\.storage\.jamendo\.com$/.test(url.hostname) ||
            url.protocol !== "https:" || url.port || url.username || url.password || url.hash ||
            url.pathname !== "/" || url.searchParams.getAll("trackid").join(",") !== id ||
            !["mp31","mp32"].includes(url.searchParams.get("format"))) return {};
        for (const [key,value] of url.searchParams) {
            if (!["trackid","format","from"].includes(key) || value.includes(clientId)) return {};
        }
        return {stream:url.href, license};
    } catch { return {}; }
}

// Fixed search only. Never proxy media, arbitrary endpoints or upstream errors.
async function jamendoTracks(request, params, env, fetchImpl = fetch, artist = false) {
    const reply = (data, status = 200) => json(data, status, {"cache-control": "no-store"});
    if (request.method !== "GET") return reply({error: "method"}, 405);
    if (!originAllowed(request)) return reply({error: "origin"}, 403);
    const query = (params.get("q") || "").trim();
    const weekly = params.get("view") === "week";
    const offset = params.get("offset") ?? "0";
    const id = params.get("id") || "";
    const ids = params.has("ids") ? params.get("ids").split(",") : null;
    if (ids && (artist || params.has("q") || params.has("view") || offset !== "0" ||
        params.getAll("ids").length !== 1 || ids.length > 25 ||
        !ids.every(value => /^[1-9]\d{0,14}$/.test(value)))) return reply({error:"invalid_ids"},400);
    if (artist && !/^[1-9]\d{0,14}$/.test(id)) return reply({error:"invalid_id"},400);
    if (!artist && !ids && ((weekly ? query !== "" : query.length < 2 || query.length > 120 || /[\x00-\x1f]|:\/\//.test(query))
        || !/^\d{1,5}$/.test(offset) || Number(offset) > 10000)) return reply({error: "invalid_input"}, 400);
    const clientId = env.JAMENDO_CLIENT_ID?.trim();
    if (!clientId) return reply({error: "not_configured"}, 503);
    if (!rateLimit("jamendo:" + (request.headers.get("cf-connecting-ip") || "unknown")).allowed)
        return reply({error: "rate_limited"}, 429);
    const url = new URL(artist ? "https://api.jamendo.com/v3.0/artists/" : "https://api.jamendo.com/v3.0/tracks/");
    const pageSize = 25;
    url.search = new URLSearchParams(artist ? {client_id:clientId, format:"json", id, limit:"1"} : {
        client_id: clientId, format: "json", include:"licenses", type: "single albumtrack", audioformat:"mp32", limit: String(pageSize),
        offset, imagesize: "150", ...(ids ? {id:ids.join(" ")} : weekly ? {order: "popularity_week"} : {search: query})
    }).toString();
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 9000);
    try {
        const response = await fetchImpl(url.href, {redirect:"error", signal:abort.signal});
        if (!response.ok) return reply({error:"provider"}, response.status === 429 ? 429 : 502);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let body = "", size = 0;
        for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 512000) {
                await reader.cancel();
                return reply({error:"provider"}, 502);
            }
            body += decoder.decode(value, {stream:true});
        }
        const data = JSON.parse(body + decoder.decode());
        if (data.headers?.status !== "success" || !Array.isArray(data.results)) return reply({error:"provider"}, 502);
        if (artist) {
            const row = data.results.find(item => String(item?.id) === id);
            if (!row) return reply({error:"not_found"},404);
            return reply({id, website:jamendoWebsite(row.website, clientId)});
        }
        const tracks = [];
        for (const row of data.results.slice(0,pageSize)) {
            const id = String(row?.id);
            if (!/^[1-9]\d{0,14}$/.test(id) || !row.name?.trim() || !row.artist_name?.trim()) continue;
            if (ids && !ids.includes(id)) continue;
            const image = jamendoArtwork(row.image, clientId) || jamendoArtwork(row.album_image, clientId);
            tracks.push({id, ...jamendoDetails(row), ...jamendoPlayback(row, id, clientId), title:row.name.trim(), artist:row.artist_name.trim(),
                seconds:Math.max(0, Math.floor(Number(row.duration) || 0)), image,
                url:"https://www.jamendo.com/track/" + id});
        }
        const next = Number(offset) + pageSize;
        return reply({tracks, next:!ids && data.results.length >= pageSize && next <= 10000 ? next : null});
    } catch {
        return reply({error:"provider"}, 502);
    } finally { clearTimeout(timer); }
}

/**
 * Answer `/api/v1/…`, or null when the address is not one of ours.
 *
 * Cached on the whole address, and — like the share route — only a GET may fill the cache.
 */
export async function handleApi(request, { fetchImpl, transcriptFetchImpl, env = {} } = {}) {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/jamendo/artist") return jamendoTracks(request, url.searchParams, env, fetchImpl, true);
    if (url.pathname === "/api/v1/jamendo/tracks") return jamendoTracks(request, url.searchParams, env, fetchImpl);
    if(url.pathname === "/api/v1/admission") return admissionEndpoint(request, env);

    // Podcast Index search: a different contract from the page resolvers (it answers an app, not a
    // page), a different cache rule (nothing is retained until the provider's terms are read), and
    // a separate credential. It is answered before the page cache is even considered.
    // `episode` is the byguid lookup the clip/shown resolver falls back to on an oversized feed — it is
    // a route of its own, not only an internal call, or the app could not ask for it directly
    if (/^\/api\/v1\/pi\/(?:search|categories|show|episode|discover)\/?$/.test(url.pathname)) {
        if (request.method !== "GET" && request.method !== "HEAD") {
            return new Response(JSON.stringify({ error: "Only GET is allowed." }), {
                status: 405,
                headers: { "content-type": "application/json; charset=utf-8", allow: "GET, HEAD" },
            });
        }
        const rateKey = request.headers.get("cf-connecting-ip") || "unknown";
        const path = url.pathname.replace(/\/$/, '');
        const endpoint = path.endsWith('/categories') ? categoryEndpoint
            : path.endsWith('/show') ? guidEndpoint
            : path.endsWith('/episode') ? episodeByGuidEndpoint
            : path.endsWith('/discover') ? discoverEndpoint
            : searchEndpoint;
        const answer = await endpoint(url.searchParams, { env, fetchImpl, rateKey });
        if (request.method !== "HEAD") return answer;
        return new Response(null, { status: answer.status, headers: answer.headers });
    }
    // In-stream metadata for a radio station: a JSON answer, no audio relayed. It answers any origin
    // because the data is public and the page that wants it lives on domen.si, not here.
    if (/^\/api\/v1\/icy\/?$/.test(url.pathname)) {
        return icyEndpoint(request, { fetchImpl });
    }
    if (!/^\/api\/v1\/(?:clip|show|transcript|chapters)$/.test(url.pathname)) return null;

    if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response(JSON.stringify({ error: "Only GET is allowed." }), {
            status: 405,
            headers: { "content-type": "application/json; charset=utf-8", allow: "GET, HEAD" },
        });
    }
    if (!originAllowed(request)) {
        return failure("This resolver answers only Woopod player pages.", 403);
    }

    const cache = typeof caches !== "undefined" ? caches.default : null;
    const cacheKey = new Request(url.toString(), { method: "GET" });
    if (cache) {
        const hit = await cache.match(cacheKey);
        if (hit) {
            const headers = new Headers(hit.headers);
            headers.set("x-woopod-api", "hit");
            return new Response(request.method === "HEAD" ? null : hit.body, { status: hit.status, headers });
        }
    }

    const endpoint = url.pathname.endsWith("/show") ? showEndpoint
        : url.pathname.endsWith("/chapters") ? chaptersEndpoint
        : url.pathname.endsWith("/transcript") ? transcriptEndpoint : clipEndpoint;
    let response;
    try {
        response = await endpoint(url.searchParams, { fetchImpl, transcriptFetchImpl, env });
    } catch (error) {
        response = failure(error?.message || "The podcast resolver is unavailable.", 502);
    }

    if (response.ok) {
        const headers = new Headers(response.headers);
        headers.set("x-woopod-api", "resolved");
        response = new Response(response.body, { status: response.status, headers });
        if (cache && request.method === "GET") {
            try {
                await cache.put(cacheKey, response.clone());
            } catch { /* a cache write is a bonus, never a requirement */ }
        }
    }
    // A HEAD gets the status and the headers and nothing else, on success or on failure.
    if (request.method === "HEAD") {
        return new Response(null, { status: response.status, headers: response.headers });
    }
    return response;
}
