// play.woopod.com: the association file, the origin allow-list, the canonical host, and the static door.
//
// The failures worth guarding here are the quiet ones: an assetlinks file that 404s or redirects breaks
// Android verified links with no visible symptom; a redirect for a static file moves the very history and
// favourites the second origin exists to keep; and a stale copy of the association in the Worker would drift
// from the one the site publishes.

import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

import { handleApi } from "../server/api.mjs";
import {
    ALLOWED_ORIGINS,
    ASSETLINKS_JSON,
    PLAY_ORIGIN,
    assetlinksResponse,
    isHandledPath,
    isPlayHost,
    originPermitted,
    playStatic,
} from "../server/playOrigin.mjs";
import { worker } from "../server/route.mjs";
import { shareMetadata } from "../player/share-metadata.mjs";

const SITE = "https://woopod.com";

/* ---------------------------------------------------------------- the association file */

test("the embedded association is the one the repository publishes", async () => {
    const onDisk = await readFile(new URL("../.well-known/assetlinks.json", import.meta.url), "utf8");
    assert.equal(ASSETLINKS_JSON, onDisk, "the Worker's copy must not drift from .well-known/assetlinks.json");
    const parsed = JSON.parse(ASSETLINKS_JSON);
    assert.equal(parsed[0].target.package_name, "dev.woopod");
    assert.equal(parsed[0].target.sha256_cert_fingerprints.length, 1);
});

test("assetlinks answers 200 as JSON, with no redirect, for GET and HEAD", async () => {
    const request = new Request(`${PLAY_ORIGIN}/.well-known/assetlinks.json`);
    const response = assetlinksResponse(request);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("location"), null, "an association must never redirect");
    assert.match(response.headers.get("content-type"), /^application\/json/);
    assert.deepEqual(await response.json(), JSON.parse(ASSETLINKS_JSON));

    const head = assetlinksResponse(new Request(`${PLAY_ORIGIN}/.well-known/assetlinks.json`, { method: "HEAD" }));
    assert.equal(head.status, 200);
    assert.match(head.headers.get("content-type"), /^application\/json/);
    assert.equal(await head.text(), "");

    const refused = assetlinksResponse(new Request(`${PLAY_ORIGIN}/.well-known/assetlinks.json`, { method: "POST" }));
    assert.equal(refused.status, 405);
});

/* ---------------------------------------------------------------- who may call the API */

test("both the apex and the player origin may call the resolvers", async () => {
    for (const origin of [SITE, PLAY_ORIGIN]) {
        const request = new Request(`${PLAY_ORIGIN}/api/v1/show?f=x`, { headers: { origin } });
        assert.equal(originPermitted(request), true, `${origin} must be allowed`);
    }
    const none = new Request(`${PLAY_ORIGIN}/api/v1/show?f=x`);
    assert.equal(originPermitted(none), true, "a same-origin GET sends no Origin at all");
    for (const origin of ["https://evil.example", "https://play.woopod.com.evil.example", "http://play.woopod.com"]) {
        const request = new Request(`${PLAY_ORIGIN}/api/v1/show?f=x`, { headers: { origin } });
        assert.equal(originPermitted(request), false, `${origin} must be refused`);
    }
    assert.deepEqual(ALLOWED_ORIGINS, [SITE, PLAY_ORIGIN]);
});

test("the route answers a player-origin API call and refuses a stranger's origin", async () => {
    const feed = `<?xml version="1.0"?><rss><channel><title>A show</title><item><title>One</title><guid>g1</guid>
        <enclosure url="https://cdn.example.com/a.mp3"/></item></channel></rss>`;
    const fetchImpl = async () => new Response(feed, { status: 200, headers: { "content-type": "application/rss+xml" } });

    const allowed = await handleApi(
        new Request(`${PLAY_ORIGIN}/api/v1/show?f=${encodeURIComponent("https://feeds.example.com/x.xml")}`,
            { headers: { origin: PLAY_ORIGIN } }),
        { fetchImpl },
    );
    assert.notEqual(allowed.status, 403, "a player-origin call must not be refused for its origin");

    const refused = await handleApi(
        new Request(`${PLAY_ORIGIN}/api/v1/show?f=${encodeURIComponent("https://feeds.example.com/x.xml")}`,
            { headers: { origin: "https://evil.example" } }),
        { fetchImpl },
    );
    assert.equal(refused.status, 403);
});

/* ---------------------------------------------------------------- the canonical host */

test("cards and share links name the player origin, not the apex", () => {
    const episode = shareMetadata(`${SITE}/p/?audio=${encodeURIComponent("https://cdn.example.com/a.mp3")}&title=Demo`,
        { title: "An episode", podcast: "A show" });
    assert.ok(episode.url.startsWith(`${PLAY_ORIGIN}/p?`), `expected a play address, got ${episode.url}`);
    assert.ok(episode.image.startsWith(`${PLAY_ORIGIN}/`), "the fallback image lives on the player origin too");

    const radio = shareMetadata(`${SITE}/r/?audio=${encodeURIComponent("https://stream.example.com/live.mp3")}&title=FIP`, null);
    assert.ok(radio.url.startsWith(`${PLAY_ORIGIN}/r/?`));
});

/* ---------------------------------------------------------------- the static door */

function pageFetch(map, calls = []) {
    const fetchImpl = async (url, init = {}) => {
        calls.push({ url: String(url), method: init.method || "GET" });
        const entry = map[new URL(String(url)).pathname];
        if (!entry) return new Response("missing\n", { status: 404, headers: { "content-type": "text/plain" } });
        if (entry.redirect) return new Response(null, { status: 301, headers: { location: entry.redirect } });
        return new Response(init.method === "HEAD" ? null : entry.body, {
            status: 200,
            headers: { "content-type": entry.type, "cache-control": entry.cache || "max-age=60" },
        });
    };
    return { fetchImpl, calls };
}

test("a static file is served from the site with its own type, and no redirect", async () => {
    const { fetchImpl, calls } = pageFetch({
        "/player/player.mjs": { body: "export const x = 1;\n", type: "application/javascript" },
    });
    const response = await playStatic(new Request(`${PLAY_ORIGIN}/player/player.mjs`), { fetchImpl });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("location"), null);
    assert.match(response.headers.get("content-type"), /javascript/);
    assert.equal(await response.text(), "export const x = 1;\n");
    assert.equal(calls[0].url, `${SITE}/player/player.mjs`, "the bytes come from the site itself");
});

test("a HEAD of a static file carries the headers and no body", async () => {
    const { fetchImpl } = pageFetch({ "/assets/woopod-mark.png": { body: "binary", type: "image/png" } });
    const response = await playStatic(new Request(`${PLAY_ORIGIN}/assets/woopod-mark.png`, { method: "HEAD" }), { fetchImpl });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /image\/png/);
    assert.equal(await response.text(), "");
});

test("an upstream redirect inside the site is followed here, not handed to the browser", async () => {
    const { fetchImpl, calls } = pageFetch({
        "/old/": { redirect: "/new/" },
        "/new/": { body: "<html>moved</html>", type: "text/html" },
    });
    const response = await playStatic(new Request(`${PLAY_ORIGIN}/old/`), { fetchImpl });
    assert.equal(response.status, 200, "the browser must never see a 3xx for one of our own files");
    assert.match(await response.text(), /moved/);
    assert.equal(calls.length, 2, "the hop was resolved server-side");
});

test("a redirect to another host is refused rather than followed off-site", async () => {
    const { fetchImpl } = pageFetch({ "/x": { redirect: "https://elsewhere.example/x" } });
    const response = await playStatic(new Request(`${PLAY_ORIGIN}/x`), { fetchImpl });
    assert.equal(response.status, 404);
});

test("only the share pages and the API are excluded from the static door", () => {
    for (const path of ["/api/v1/clip", "/p", "/p/", "/c/", "/show", "/r/", "/.well-known/assetlinks.json"]) {
        assert.equal(isHandledPath(path), true, `${path} belongs to the worker's own handlers`);
    }
    for (const path of ["/", "/index.html", "/player/player.mjs", "/assets/x.png", "/show/index.html"]) {
        assert.equal(isHandledPath(path), false, `${path} is a static file`);
    }
});

/* ---------------------------------------------------------------- the entry point */

test("the worker serves the player host itself and still passes the apex through", async () => {
    const fetchCalls = [];
    const { fetchImpl } = pageFetch({ "/player/player.mjs": { body: "export {};\n", type: "application/javascript" } });

    // the play host: a static file, then the association file
    const instance = worker({});
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
        fetchCalls.push(String(input));
        // the worker's static proxy calls the global fetch; answer it like the site would
        if (String(input).startsWith(SITE)) return fetchImpl(input, init);
        return new Response("passed-through", { status: 200, headers: { "content-type": "text/plain" } });
    };
    try {
        const asset = await instance.fetch(new Request(`${PLAY_ORIGIN}/player/player.mjs`));
        assert.equal(asset.status, 200);
        assert.match(asset.headers.get("content-type"), /javascript/);

        const links = await instance.fetch(new Request(`${PLAY_ORIGIN}/.well-known/assetlinks.json`, { method: "HEAD" }));
        assert.equal(links.status, 200);
        assert.match(links.headers.get("content-type"), /^application\/json/);

        // the apex passes an unknown path through to the site, as it always did
        const apex = await instance.fetch(new Request(`${SITE}/player/player.mjs`));
        assert.equal(await apex.text(), "passed-through");
    } finally {
        globalThis.fetch = originalFetch;
    }
    assert.ok(isPlayHost("play.woopod.com"));
    assert.equal(isPlayHost("woopod.com"), false);
});

/* ---------------------------------------------------------------- the front door */

test("the player origin's root goes to the player, not the site's presentation page", async () => {
    const instance = worker({});
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input) => {
        calls.push(String(input));
        return new Response("<html>presentation page</html>", { status: 200, headers: { "content-type": "text/html" } });
    };
    try {
        for (const path of ["/", "/index.html"]) {
            const response = await instance.fetch(new Request(`${PLAY_ORIGIN}${path}`, { redirect: "manual" }));
            assert.equal(response.status, 302, `${path} must answer with the player, not the marketing page`);
            assert.equal(response.headers.get("location"), "/p/", "same host, one hop");
            assert.equal(response.headers.get("cache-control"), "no-store");
            assert.match(response.headers.get("x-woopod-origin"), /play/);
        }
        assert.equal(calls.length, 0, "the root never fetches the site's presentation page");

        // the apex root is untouched: it is the presentation page, and that is correct there
        const apex = await instance.fetch(new Request(`${SITE}/`, { redirect: "manual" }));
        assert.equal(apex.status, 200);
        assert.match(await apex.text(), /presentation page/);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("the player's own share link names the player host", async () => {
    const source = await readFile(new URL("../player/player.mjs", import.meta.url), "utf8");
    assert.match(source, /shared\.host = 'play\.woopod\.com'/, "a shared link must point at the canonical host");
    assert.doesNotMatch(source, /shared\.host = 'woopod\.com'/, "the apex must not be baked into the share link");

    // and the conversation scoping still accepts notes written against the apex
    const social = await readFile(new URL("../player/social.mjs", import.meta.url), "utf8");
    assert.match(social, /host !== "woopod\.com" && host !== "play\.woopod\.com"/);
    assert.match(social, /\^https:\\\/\\\/\(\?:play\\\.\)\?woopod\\\.com\\\/c/);
});
