// /api/v1/pi/discover — one call for "what is out there", three provider endpoints behind it.
//
// The provider route is a route, not only a function: an endpoint that exists and is imported while the
// router's regex does not list it answers GitHub Pages' 404, which reads like a routing-pattern problem
// and is not one. So half of these tests go through `handleApi` with a URL, not through the handler.

import test from "node:test";
import assert from "node:assert/strict";

import { handleApi } from "../server/api.mjs";
import { discoverEndpoint, readDiscoverRequest } from "../server/podcastindex.mjs";

const ENV = { PI_API_KEY: "test-key-not-a-real-one", PI_API_SECRET: "test-secret-not-a-real-one" };

const FEED = (id) => ({
    id,
    title: `  Show ${id}  `,
    url: `https://example.com/${id}/feed.xml`,
    link: `https://example.com/${id}/`,
    description: "What it is about.",
    artwork: `https://example.com/${id}/art.jpg`,
    author: "Someone",
    language: "en",
    episodeCount: 12,
    categories: { 1: "Technology" },
    lastUpdateTime: 1762990000,
});

const EPISODE = (id) => ({
    id,
    title: `  Episode ${id}  `,
    description: "What happens in it.",
    guid: `guid-${id}`,
    datePublished: 1762990000,
    enclosureUrl: `https://cdn.example.com/${id}.mp3`,
    enclosureType: "audio/mpeg",
    feedId: 920666,
    feedTitle: "A Test Show",
    feedUrl: "https://example.com/feed.xml",
    feedImage: "https://example.com/art.jpg",
    image: `https://example.com/${id}.jpg`,
});

function fakeFetch(payload) {
    const calls = [];
    const impl = async (url) => {
        calls.push(String(url));
        return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
    };
    impl.calls = calls;
    return impl;
}

test("the request reader defaults to trending and refuses what it does not document", () => {
    const ok = readDiscoverRequest(new URLSearchParams(""));
    assert.equal(ok.ok, true);
    assert.equal(ok.value.type, "trending");
    assert.equal(ok.value.limit, 20);

    // the app's words are accepted, and map to the same provider calls
    assert.equal(readDiscoverRequest(new URLSearchParams("type=shows")).value.type, "trending");
    assert.equal(readDiscoverRequest(new URLSearchParams("type=recent")).value.type, "episodes");

    assert.equal(readDiscoverRequest(new URLSearchParams("type=everything")).error.code, "type_invalid");
    assert.equal(readDiscoverRequest(new URLSearchParams("limit=0")).error.code, "limit_invalid");
    assert.equal(readDiscoverRequest(new URLSearchParams("limit=abc")).error.code, "limit_invalid");
    assert.equal(readDiscoverRequest(new URLSearchParams("cat=tech")).error.code, "category_invalid");
    assert.equal(readDiscoverRequest(new URLSearchParams("lang=toolong")).error.code, "lang_invalid");
    assert.equal(readDiscoverRequest(new URLSearchParams("since=yesterday")).error.code, "since_invalid");
    assert.equal(readDiscoverRequest(new URLSearchParams("before=now")).error.code, "before_invalid");

    // a limit above the ceiling is clamped, not refused, and the answer states the limit used
    assert.equal(readDiscoverRequest(new URLSearchParams("limit=9999")).value.limit, 200);
});

test("GET /api/v1/pi/discover?type=trending answers shows from podcasts/trending", async () => {
    const fetchImpl = fakeFetch({ status: "true", feeds: [FEED(1), FEED(2)] });
    const response = await handleApi(new Request("https://woopod.com/api/v1/pi/discover?type=trending&limit=2&lang=en"), { env: ENV, fetchImpl });
    assert.ok(response, "the route must answer rather than fall through to the static site");
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /application\/json/);
    const body = await response.json();
    assert.equal(body.type, "trending");
    assert.equal(body.limit, 2);
    assert.equal(body.language, "en");
    assert.equal(body.results.shows.length, 2);
    assert.equal(body.results.shows[0].title, "Show 1", "the mapping trims the provider's whitespace");
    assert.equal(body.results.shows[0].feedUrl, "https://example.com/1/feed.xml");
    const called = new URL(fetchImpl.calls[0]);
    assert.equal(called.pathname, "/api/1.0/podcasts/trending");
    assert.equal(called.searchParams.get("max"), "2");
    assert.equal(called.searchParams.get("lang"), "en");
    assert.equal(called.searchParams.get("cat"), null, "an absent category is not sent as an empty one");
});

test("type=episodes asks recent/episodes and maps episodes, not feeds", async () => {
    const fetchImpl = fakeFetch({ status: "true", items: [EPISODE(7)] });
    const response = await handleApi(new Request("https://woopod.com/api/v1/pi/discover?type=episodes&before=1762990000"), { env: ENV, fetchImpl });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.type, "episodes");
    assert.equal(body.results.episodes[0].title, "Episode 7");
    assert.equal(body.results.episodes[0].audioUrl, "https://cdn.example.com/7.mp3");
    assert.equal(body.results.shows, undefined, "an episode answer carries no shows");
    const called = new URL(fetchImpl.calls[0]);
    assert.equal(called.pathname, "/api/1.0/recent/episodes");
    assert.equal(called.searchParams.get("before"), "1762990000");
});

test("type=feeds asks recent/feeds with the since cursor", async () => {
    const fetchImpl = fakeFetch({ feeds: [FEED(3)] });
    const response = await handleApi(new Request("https://woopod.com/api/v1/pi/discover?type=feeds&since=1762000000&cat=13"), { env: ENV, fetchImpl });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.category, "13");
    assert.equal(body.since, "1762000000");
    const called = new URL(fetchImpl.calls[0]);
    assert.equal(called.pathname, "/api/1.0/recent/feeds");
    assert.equal(called.searchParams.get("cat"), "13");
    assert.equal(called.searchParams.get("since"), "1762000000");
});

test("unknown query parameters never reach the provider", async () => {
    const fetchImpl = fakeFetch({ feeds: [] });
    await handleApi(new Request("https://woopod.com/api/v1/pi/discover?type=trending&url=https://evil.example/x&max=500&q=anything"), { env: ENV, fetchImpl });
    const called = new URL(fetchImpl.calls[0]);
    assert.equal(called.searchParams.get("url"), null);
    assert.equal(called.searchParams.get("q"), null);
    assert.equal(called.searchParams.get("max"), "20", "max is ours to set from limit, not the caller's to choose");
});

test("it refuses rather than pretends: no credentials, a bad type, the wrong method", async () => {
    const unconfigured = await handleApi(new Request("https://woopod.com/api/v1/pi/discover"), { env: {}, fetchImpl: fakeFetch({ feeds: [] }) });
    assert.equal(unconfigured.status, 503);
    assert.equal((await unconfigured.json()).error.code, "not_configured");

    const fetchImpl = fakeFetch({ feeds: [] });
    const bad = await handleApi(new Request("https://woopod.com/api/v1/pi/discover?type=everything"), { env: ENV, fetchImpl });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error.code, "type_invalid");
    assert.equal(fetchImpl.calls.length, 0, "a rejected request never touches the provider");

    const post = await handleApi(new Request("https://woopod.com/api/v1/pi/discover", { method: "POST" }), { env: ENV, fetchImpl });
    assert.equal(post.status, 405);

    const head = await handleApi(new Request("https://woopod.com/api/v1/pi/discover", { method: "HEAD" }), { env: ENV, fetchImpl });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
});

test("an unexpected provider body is a 502 with words, not a crash", async () => {
    const response = await discoverEndpoint(new URLSearchParams("type=trending"), { env: ENV, fetchImpl: fakeFetch({ status: "true" }) });
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error.code, "provider_error");
});

test("the neighbours still dispatch to their own handlers", async () => {
    const fetchImpl = fakeFetch({ feeds: [FEED(9)] });
    const search = await handleApi(new Request("https://woopod.com/api/v1/pi/search?q=anything"), { env: ENV, fetchImpl });
    assert.equal(search.status, 200);
    assert.match(new URL(fetchImpl.calls.at(-1)).pathname, /search\/byterm/);

    const categories = await handleApi(new Request("https://woopod.com/api/v1/pi/categories"), { env: ENV, fetchImpl });
    assert.equal(categories.status, 200);
    assert.match(new URL(fetchImpl.calls.at(-1)).pathname, /categories\/list/);
});
