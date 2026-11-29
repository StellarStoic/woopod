// Tests for the ICY metadata route: the de-interleaver, the block parser, and the endpoint's refusals.
//
// The interesting failures here are not "does it work on a good stream" — they are the boundaries: a chunk
// that ends on the length byte, a block that arrives in four pieces, an empty block that means "no change",
// a title with a dash inside the song name, and a station that redirects somewhere private.

import assert from "node:assert/strict";
import test from "node:test";

import {
    createIcyReader,
    icyEndpoint,
    icyFields,
    icyParseTarget,
    isPrivateAddress,
    readIcyMetadata,
    splitIcyTitle,
} from "../server/icyMetadata.mjs";

/* ---------------------------------------------------------------- the block parser */

test("a block becomes fields, and the NUL padding is not part of any of them", () => {
    const raw = "StreamTitle='Thomas Lemmer - Faith';StreamUrl='https://somafm.com/logos/512/groovesalad512.jpg';"
        + "\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0";
    const fields = icyFields(raw);
    assert.equal(fields.StreamTitle, "Thomas Lemmer - Faith");
    assert.equal(fields.StreamUrl, "https://somafm.com/logos/512/groovesalad512.jpg");
    assert.equal(Object.keys(fields).length, 2);
});

test("an empty block parses to nothing rather than throwing", () => {
    assert.deepEqual(icyFields(""), {});
    assert.deepEqual(icyFields("\0\0\0\0"), {});
});

test("a value that contains a quote ends at the quote, because ICY has no escape for one", () => {
    const fields = icyFields("StreamTitle='Guns N' Roses - November Rain';");
    assert.equal(fields.StreamTitle, "Guns N");
});

test("artist and song split on the last separator, whichever dash the station uses", () => {
    assert.deepEqual(splitIcyTitle("KINGS OF LEON - PYRO"), { artist: "KINGS OF LEON", song: "PYRO" });
    assert.deepEqual(splitIcyTitle("Thomas Lemmer – Faith"), { artist: "Thomas Lemmer", song: "Faith" });
    assert.deepEqual(splitIcyTitle("Artist — Song"), { artist: "Artist", song: "Song" });
    // no separator: the whole thing is the song, and the artist is not invented
    assert.deepEqual(splitIcyTitle("Just A Title"), { artist: null, song: "Just A Title" });
    // an empty side is not a split either
    assert.deepEqual(splitIcyTitle("Artist - "), { artist: null, song: "Artist -" });
    assert.deepEqual(splitIcyTitle(""), { artist: null, song: null });
});

test("whitespace is normalised, because stations pad titles", () => {
    assert.deepEqual(splitIcyTitle("  A   Band   -   A   Song  "), { artist: "A Band", song: "A Song" });
});

/* ---------------------------------------------------------------- the de-interleaver */

/** Build one stream segment: `metaint` audio bytes, one length byte, the block padded to a multiple of 16. */
function segment(metaint, text, audioFill = 0x41) {
    const body = Buffer.from(text, "utf8");
    const blocks = Math.ceil(body.length / 16);
    const padded = Buffer.alloc(blocks * 16);
    body.copy(padded);
    return Buffer.concat([Buffer.alloc(metaint, audioFill), Buffer.from([blocks]), padded]);
}

test("the reader finds a block that arrives in one piece", () => {
    const reader = createIcyReader(16000);
    const step = reader.push(segment(16000, "StreamTitle='A - B';"));
    assert.ok(step.block, "a block should have been assembled");
    assert.equal(icyFields(step.block).StreamTitle, "A - B");
});

test("the reader finds a block when the chunk boundaries fall inside the audio run", () => {
    const reader = createIcyReader(64);
    const stream = segment(64, "StreamTitle='X - Y';");
    let block = null;
    for (let index = 0; index < stream.length && !block; index += 3) {
        const step = reader.push(stream.subarray(index, index + 3));
        if (step.block) block = step.block;
    }
    assert.ok(block, "3-byte chunks should still produce the block");
    assert.equal(icyFields(block).StreamTitle, "X - Y");
});

test("the reader finds a block when a chunk ends on the length byte and resumes", () => {
    const reader = createIcyReader(8);
    const stream = segment(8, "StreamTitle='Split Me';");
    // 8 audio bytes, then the length byte alone, then the block
    assert.equal(reader.push(stream.subarray(0, 9)).block, null);
    const step = reader.push(stream.subarray(9));
    assert.ok(step.block);
    assert.equal(icyFields(step.block).StreamTitle, "Split Me");
});

test("an empty block means no change and the reader waits for the next one", () => {
    const reader = createIcyReader(4);
    const empty = Buffer.concat([Buffer.alloc(4, 0x41), Buffer.from([0])]);
    assert.equal(reader.push(empty).block, null, "an empty block is not an answer");
    const real = segment(4, "StreamTitle='Second Time';");
    const step = reader.push(real);
    assert.ok(step.block);
    assert.equal(icyFields(step.block).StreamTitle, "Second Time");
    assert.equal(reader.blocksSeen, 2, "the empty block still counts as a block");
});

test("a block length is the length byte times sixteen", () => {
    const reader = createIcyReader(2);
    const text = "StreamTitle='0123456789AB';";          // 25 bytes -> 2 blocks -> 32 padded
    const step = reader.push(segment(2, text));
    assert.ok(step.block);
    assert.equal(step.block.length, 32);
});

test("a reader refuses a metaint that is not a positive number", () => {
    assert.throws(() => createIcyReader(0), /positive metaint/);
    assert.throws(() => createIcyReader("nonsense"), /positive metaint/);
});

/* ---------------------------------------------------------------- the address rules */

test("private, loopback, link-local and reserved addresses are refused", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "192.168.0.1", "172.16.5.5", "169.254.1.1", "0.0.0.0",
        "100.64.0.1", "224.0.0.1", "::1", "fe80::1", "fc00::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1"]) {
        assert.equal(isPrivateAddress(address), true, `${address} should be refused`);
    }
    for (const address of ["1.1.1.1", "94.140.14.14", "2606:4700:4700::1111"]) {
        assert.equal(isPrivateAddress(address), false, `${address} should be allowed`);
    }
});

test("only http and https addresses without credentials or fragments are accepted", () => {
    assert.equal(icyParseTarget("https://ice1.somafm.com/groovesalad-128-mp3").ok, true);
    assert.equal(icyParseTarget("ftp://example.org/x").status, 400);
    assert.equal(icyParseTarget("https://user:pass@example.org/x").status, 403);
    assert.equal(icyParseTarget("https://example.org/x#frag").status, 400);
    assert.equal(icyParseTarget("").status, 400);
    assert.equal(icyParseTarget("https://" + "a".repeat(3000)).status, 400);
});

/* ---------------------------------------------------------------- the fetch, with a fake station */

/** A fetch that answers like an Icecast server: headers, then an interleaved body. */
function stationFetch({ metaint = 16, title = "Artist - Song", headers = {}, redirectTo = null, status = 200 } = {}) {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
        calls.push({ url: String(url), headers: init.headers || {} });
        if (redirectTo) {
            return new Response(null, { status: 302, headers: { location: redirectTo } });
        }
        const responseHeaders = new Headers({
            "content-type": "audio/mpeg",
            server: "Icecast 2.4.4",
            "icy-name": "Test FM",
            "icy-genre": "Test",
            "icy-br": "128",
            ...headers,
        });
        if (metaint) responseHeaders.set("icy-metaint", String(metaint));
        const body = title === null ? Buffer.alloc(0) : segment(metaint || 16, `StreamTitle='${title}';`);
        return new Response(body, { status, headers: responseHeaders });
    };
    fetchImpl.calls = calls;
    return fetchImpl;
}

const publicResolution = async () => ["93.184.216.34"];

test("a station with metadata is read down to the block, and its own headers are kept", async () => {
    const fetchImpl = stationFetch({ metaint: 16, title: "Thomas Lemmer - Faith" });
    const result = await readIcyMetadata(new URL("https://station.example/stream"),
        { fetchImpl, resolveHost: publicResolution });
    assert.equal(result.ok, true);
    assert.equal(result.metaint, 16);
    assert.equal(result.title, "Thomas Lemmer - Faith");
    assert.equal(result.artist, "Thomas Lemmer");
    assert.equal(result.song, "Faith");
    assert.equal(result.icy.name, "Test FM");
    assert.equal(result.icy.genre, "Test");
    assert.equal(result.server, "Icecast 2.4.4");
    assert.match(result.raw, /^StreamTitle='Thomas Lemmer - Faith';/);
    assert.equal(fetchImpl.calls[0].headers["icy-metadata"], "1", "the request must ask for metadata");
});

test("a station that offers no icy-metaint is reported as such, not as a failure", async () => {
    const fetchImpl = stationFetch({ metaint: 0 });
    const result = await readIcyMetadata(new URL("https://station.example/stream"),
        { fetchImpl, resolveHost: publicResolution });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "no-icy-metadata");
    assert.equal(result.metaint, 0);
    assert.equal(result.icy.name, "Test FM");
});

test("a redirect to a private address is refused before it is followed", async () => {
    let calls = 0;
    const fetchImpl = async (url) => {
        calls += 1;
        return new Response(null, { status: 302, headers: { location: "http://127.0.0.1:8080/stream" } });
    };
    const result = await readIcyMetadata(new URL("https://station.example/stream"),
        { fetchImpl, resolveHost: publicResolution });
    assert.equal(result.reason, "forbidden-destination");
    assert.equal(calls, 1, "the redirected address must not be fetched");
});

test("the artwork field is only taken when it is a picture", async () => {
    const fetchImpl = stationFetch({
        metaint: 16,
        title: "A - B",
        headers: {},
    });
    const withArt = await readIcyMetadata(new URL("https://station.example/stream"),
        { fetchImpl, resolveHost: publicResolution });
    assert.equal(withArt.artwork, null, "a plain title carries no artwork");

    const fancy = stationFetch({ metaint: 16, title: "A - B" });
    const originalJson = fancy;
    // rebuild a station whose block carries StreamUrl, by hand
    const block = Buffer.from("StreamTitle='A - B';StreamUrl='https://cdn.example/cover.jpg';", "utf8");
    const blocks = Math.ceil(block.length / 16);
    const padded = Buffer.alloc(blocks * 16);
    block.copy(padded);
    const body = Buffer.concat([Buffer.alloc(16), Buffer.from([blocks]), padded]);
    void originalJson;
    const artFetch = async () => new Response(body, {
        status: 200,
        headers: { "content-type": "audio/mpeg", "icy-metaint": "16" },
    });
    const result = await readIcyMetadata(new URL("https://station.example/stream"),
        { fetchImpl: artFetch, resolveHost: publicResolution });
    assert.equal(result.artwork, "https://cdn.example/cover.jpg");
});

/* ---------------------------------------------------------------- the route */

test("the route answers JSON with a public cache header and no credentials", async () => {
    const fetchImpl = stationFetch({ metaint: 16, title: "Route - Test" });
    const request = new Request("https://woopod.com/api/v1/icy?u=" + encodeURIComponent("https://station.example/stream"));
    const response = await icyEndpoint(request, { fetchImpl, resolveHost: publicResolution });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.match(response.headers.get("cache-control"), /max-age=\d+/);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.artist, "Route");
    assert.equal(body.song, "Test");
});

test("the route refuses a missing address and a private destination with different statuses", async () => {
    const missing = await icyEndpoint(new Request("https://woopod.com/api/v1/icy"),
        { fetchImpl: stationFetch(), resolveHost: publicResolution });
    assert.equal(missing.status, 400);

    const forbidden = await icyEndpoint(new Request("https://woopod.com/api/v1/icy?u=" + encodeURIComponent("http://192.168.1.1/stream")),
        { fetchImpl: stationFetch(), resolveHost: publicResolution });
    assert.equal(forbidden.status, 403);
    const body = await forbidden.json();
    assert.equal(body.reason, "forbidden-destination");
});

test("the route refuses a method that is not a read", async () => {
    const response = await icyEndpoint(new Request("https://woopod.com/api/v1/icy?u=https%3A%2F%2Fstation.example%2Fstream",
        { method: "POST" }), { fetchImpl: stationFetch(), resolveHost: publicResolution });
    assert.equal(response.status, 405);
});
