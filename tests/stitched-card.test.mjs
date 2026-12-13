// A stitched clip is one episode played as an ordered list of ranges. The page builds that timeline
// itself; this file is about what the *server* says for such a link — the share card crawlers read and
// the validation that keeps it honest. The rule under test: once `r` is present it decides the wording,
// so a malformed sequence yields no range claim at all instead of quietly advertising its first s/e
// segment, which the player would then refuse to play.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { handle } from "../server/route.mjs";
import { renderShareMetadata, shareMetadata, stitchedRanges } from "../player/share-metadata.mjs";

const CLIP_PAGE = readFileSync(new URL("../c/index.html", import.meta.url), "utf8");
const ORIGIN = "https://woopod.com";
const CANONICAL = "https://play.woopod.com";
const FEED = "https%3A%2F%2Ffeeds.example.com%2Ffeed.xml";
const episode = { title: "A long episode", podcast: "The Show", audio: "https://cdn.example.com/a.mp3" };

const clipUrl = (search) => `${CANONICAL}/c/?f=${FEED}&eg=ep-42&${search}`;
const card = (search, extra = {}) => shareMetadata(clipUrl(search), { ...episode, ...extra });
const metaContent = (html, key) => {
    const match = new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`).exec(html);
    return match ? match[1] : null;
};

test("a valid stitched sequence is summarised by its range count and summed duration", () => {
    // 10 s + 10 s = 20 s across two ranges, whose order is the user's own
    const data = card("s=40&e=50&r=40,50;10,20");
    assert.match(data.description, /2 ranges/);
    assert.match(data.description, /0:20/);
    assert.match(data.title, /A long episode/);
    assert.ok(data.url.includes("r=40"), "the canonical address keeps the whole query");
});

test("range order is significant: a backwards timeline is still valid", () => {
    assert.deepEqual(stitchedRanges("100,110;5,15"), { count: 2, total: 20 });
    assert.deepEqual(stitchedRanges("3600,3660;0,30"), { count: 2, total: 90 });
    assert.match(card("s=100&e=110&r=100,110;5,15").description, /2 ranges · 0:20/);
});

test("decimal seconds to three places are accepted, a fourth is not", () => {
    assert.deepEqual(stitchedRanges("1.5,2.25;3.125,4"), { count: 2, total: 1.625 });
    assert.equal(stitchedRanges("1.2345,2;3,4"), null);
});

test("a malformed sequence claims no range instead of falling back to the first segment", () => {
    for (const bad of ["5,4;1,2", "1,2", "1,x;2,3", "1,2;3", "1,2;3,4;", "-1,2;3,4", "1,2;3,4.5678"]) {
        const data = card(`s=40&e=50&r=${encodeURIComponent(bad)}`);
        assert.doesNotMatch(data.description, /\d+:\d\d–\d+:\d\d/, `${bad} must not show the s/e fallback`);
        assert.doesNotMatch(data.description, /ranges/, `${bad} must not claim ranges`);
        assert.match(data.description, /Listen to a clip/, "it is still a clip card");
    }
});

test("an oversized sequence is refused rather than truncated", () => {
    const many = Array.from({ length: 33 }, (_, i) => `${i * 10},${i * 10 + 5}`).join(";");
    assert.equal(stitchedRanges(many), null);
    assert.doesNotMatch(card(`s=0&e=5&r=${encodeURIComponent(many)}`).description, /ranges/);
    const long = Array.from({ length: 24 }, (_, i) => `${i},${i + 0.5}`).join(";");
    assert.ok(stitchedRanges(long), "24 ranges are within the cap");
});

test("a plain clip keeps the range wording it always had", () => {
    const data = card("s=15&e=45");
    assert.match(data.description, /0:15–0:45/);
    assert.doesNotMatch(data.description, /ranges/);
});

test("an over-long query still yields the generic card and no query in the canonical", () => {
    // No episode metadata: with nothing resolved and a query too long to trust, the card must not
    // pretend to know anything about the link.
    const filler = "x".repeat(8193);
    const data = shareMetadata(clipUrl(`s=1&e=2&c=${filler}`), null);
    assert.equal(data.title, "A good listen, shared with Woopod");
    assert.equal(data.url, `${CANONICAL}/c`);
});

test("a stitched clip never advertises og:audio, and the route resolves its card", async () => {
    const html = renderShareMetadata(CLIP_PAGE, card("s=40&e=50&r=40,50;10,20"));
    assert.doesNotMatch(html, /og:audio/);

    const response = await handle(
        new Request(`${ORIGIN}/c/?f=${FEED}&eg=ep-42&s=40&e=50&r=40%2C50%3B10%2C20`),
        { getPage: () => new Response(CLIP_PAGE, { status: 200 }), env: {} },
    );
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-woopod-preview"), "fallback", "no feed is reachable in a test");
    assert.match(metaContent(body, "og:url").replace(/&amp;/g, "&"), /r=40%2C50%3B10%2C20/);
});
