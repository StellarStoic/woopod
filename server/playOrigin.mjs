// THE PLAYER ORIGIN — play.woopod.com.
//
// woopod.com is the site. play.woopod.com is the same site's player surface on an origin of its own, for one
// reason: browser history, favourites and same-origin storage belong to an origin, and a player that jumps
// hosts loses them. So play must serve the pages and the assets *itself* — never a redirect to woopod.com —
// and the share links it emits must name play, not the apex.
//
// It cannot lean on GitHub Pages the way the apex does: Pages serves exactly one custom domain per site, and
// its certificate covers woopod.com, so a second hostname pointed at it fails before a byte is returned (and
// Full (strict) would refuse the handshake). The Worker is therefore the origin for this host, and the static
// bytes are fetched from the site itself. Cloudflare's own edge cache answers most of them.
//
// Pages of ours (/p, /c, /show, /r) and the API are handled by the same code as on the apex; everything else
// here is the site, served without the browser ever leaving play.woopod.com.

export const PLAY_ORIGIN = "https://play.woopod.com";
export const PLAY_HOST = "play.woopod.com";
export const PLAY_SITE_ORIGIN = "https://woopod.com";

/** Origins allowed to call the resolvers from a page. Same-origin calls may send no Origin at all. */
export const ALLOWED_ORIGINS = [PLAY_SITE_ORIGIN, PLAY_ORIGIN];

/**
 * Where the player origin's own root goes.
 *
 * The site's `/` is its presentation page — Experience, Documentation, Icons, Roadmap. That is the right front
 * door for woopod.com and the wrong one for the host a browser opens to listen, so the root answers with the
 * player instead. Same host, one hop: the URL a listener ends up on is `play.woopod.com/p/`, and nothing here
 * ever names the apex.
 */
export const PLAY_ROOT_TARGET = "/p/";

/** Paths that belong to the share pages and the API, and must never be proxied as static files. */
const HANDLED_PATHS = [
    /^\/api\//,
    // exact, like kindOf(): a loose /^\/p\/?/ also swallowed /player/player.mjs and every /podcast/… path,
    // which then fell through to the origin and answered nothing
    /^\/p\/?$/,
    /^\/c\/?$/,
    /^\/show\/?$/,
    /^\/r\/?$/,
    /^\/\.well-known\/assetlinks\.json$/,
];

const ASSETLINKS_CONTENT_TYPE = "application/json; charset=utf-8";
const STATIC_CACHE_SECONDS = 300;
const STATIC_TIMEOUT_MS = 10_000;
const MAX_STATIC_REDIRECTS = 2;

/**
 * The Android app association, byte for byte what the site publishes.
 *
 * It is embedded rather than proxied so this host answers it even if the apex is unreachable: a 3xx or a 404
 * on this file silently breaks the app's verified links, and an association that only works when another host
 * is up is not an association. `tests/play-origin.test.mjs` fails if this copy and `.well-known/assetlinks.json`
 * in the repository ever disagree.
 */
export const ASSETLINKS_JSON = `[
  {
    "relation": [
      "delegate_permission/common.handle_all_urls"
    ],
    "target": {
      "namespace": "android_app",
      "package_name": "dev.woopod",
      "sha256_cert_fingerprints": [
        "2E:41:A1:C3:2A:5E:A1:27:2A:76:DE:09:79:BB:02:4F:BC:93:D3:55:EF:F5:28:A3:EE:83:A2:A7:E9:24:00:46"
      ]
    }
  }
]
`;

export function isPlayHost(hostname) {
    return String(hostname || "").toLowerCase() === PLAY_HOST;
}

/** Is this request an origin the resolvers may answer? A missing Origin is a same-origin GET. */
export function originPermitted(request) {
    const origin = request.headers.get("origin");
    if (!origin) return true;
    try {
        const url = new URL(origin);
        return ALLOWED_ORIGINS.includes(`${url.protocol}//${url.host}`);
    } catch {
        return false;
    }
}

/** Is this path one the share handler or the API owns? */
export function isHandledPath(pathname) {
    return HANDLED_PATHS.some(pattern => pattern.test(pathname));
}

/** `GET`/`HEAD` on `/.well-known/assetlinks.json`: 200, JSON, and never a redirect. */
export function assetlinksResponse(request) {
    if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response(JSON.stringify({error: "Only GET and HEAD are allowed."}), {
            status: 405,
            headers: {"content-type": "application/json; charset=utf-8", allow: "GET, HEAD", "cache-control": "no-store"},
        });
    }
    return new Response(request.method === "HEAD" ? null : ASSETLINKS_JSON, {
        status: 200,
        headers: {
            "content-type": ASSETLINKS_CONTENT_TYPE,
            // short enough that a fingerprint change reaches phones quickly, long enough to be cheap
            "cache-control": "public, max-age=300",
            "x-content-type-options": "nosniff",
        },
    });
}

/**
 * Serve one of the site's static files at this origin.
 *
 * Fetched from the site itself rather than raw.githubusercontent: the site serves every file with the type a
 * browser needs (an ES module served as text/plain is refused outright), and Cloudflare's cache already holds
 * it. A redirect from upstream is followed here, inside the Worker — passing a 301 for woopod.com to the
 * browser would move the very history and favourites this host exists to keep, and would be a silent lie about
 * where the file lives.
 */
export async function playStatic(request, { fetchImpl = (...args) => fetch(...args), siteOrigin = PLAY_SITE_ORIGIN } = {}) {
    const url = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method not allowed\n", {
            status: 405,
            headers: {"content-type": "text/plain; charset=utf-8", allow: "GET, HEAD", "cache-control": "no-store"},
        });
    }

    let target = `${siteOrigin.replace(/\/$/, "")}${url.pathname}${url.search}`;
    let upstream = null;
    for (let hop = 0; hop <= MAX_STATIC_REDIRECTS; hop += 1) {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), STATIC_TIMEOUT_MS) : null;
        try {
            upstream = await fetchImpl(target, {
                method: "GET",                       // Icecast is not involved here; Pages answers HEAD, but a GET
                redirect: "manual",                  // keeps the body available for the GET case below
                headers: {
                    accept: request.headers.get("accept") || "*/*",
                    "accept-encoding": request.headers.get("accept-encoding") || "gzip, br",
                    "user-agent": request.headers.get("user-agent") || "woopod-player-origin/1.0 (+https://woopod.com)",
                },
                signal: controller?.signal,
            });
        } catch (error) {
            const aborted = error?.name === "AbortError";
            return new Response(aborted ? "Upstream timeout\n" : "Upstream unreachable\n", {
                status: aborted ? 504 : 502,
                headers: {"content-type": "text/plain; charset=utf-8", "cache-control": "no-store"},
            });
        } finally {
            if (timer) clearTimeout(timer);
        }

        if ([301, 302, 303, 307, 308].includes(upstream.status)) {
            const location = upstream.headers.get("location");
            if (upstream.body) { try { await upstream.body.cancel(); } catch { /* already gone */ } }
            if (!location) break;
            const next = new URL(location, target);
            // Only stay inside the site: a redirect to another host is not a file of ours, and this origin
            // must not become a doorway to somewhere else.
            if (next.origin !== new URL(siteOrigin).origin) {
                return new Response("Not found\n", {
                    status: 404,
                    headers: {"content-type": "text/plain; charset=utf-8", "cache-control": "no-store"},
                });
            }
            target = next.toString();
            continue;
        }
        break;
    }

    if (!upstream || [301, 302, 303, 307, 308].includes(upstream.status)) {
        return new Response("Not found\n", {
            status: 404,
            headers: {"content-type": "text/plain; charset=utf-8", "cache-control": "no-store"},
        });
    }

    const headers = new Headers();
    for (const name of ["content-type", "content-length", "etag", "last-modified", "accept-ranges", "content-range", "content-encoding", "vary"]) {
        const value = upstream.headers.get(name);
        if (value) headers.set(name, value);
    }
    headers.set("cache-control", upstream.headers.get("cache-control") || `public, max-age=${STATIC_CACHE_SECONDS}`);
    headers.set("x-content-type-options", "nosniff");
    // say where the bytes came from, so a wrong file is a one-request diagnosis
    headers.set("x-woopod-origin", "play");
    // a HEAD asks about the file, not for it
    if (request.method === "HEAD" || !upstream.body) {
        if (upstream.body) { try { await upstream.body.cancel(); } catch { /* already gone */ } }
        return new Response(null, {status: upstream.status, headers});
    }
    return new Response(upstream.body, {status: upstream.status, headers});
}
