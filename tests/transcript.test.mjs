import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { clipEndpoint, handleApi, transcriptEndpoint } from "../server/api.mjs";
import { matchEpisode, parseFeed } from "../server/resolver.mjs";
import { chooseTranscript, parseTranscript, transcriptFormat } from "../server/transcript.mjs";

const feed = `<?xml version="1.0"?><rss xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel>
  <title>Transcript Show</title><item><title>Words</title><guid>words-1</guid>
  <enclosure url="https://cdn.example.com/words.mp3"/>
  <podcast:transcript url="https://cdn.example.com/words.vtt?x=1&amp;y=2" type="text/vtt" language="en"/>
  <podcast:transcript url="https://cdn.example.com/words.txt" type="text/plain" language="en"/>
  </item></channel></rss>`;
const feedResult = async () => ({ body: feed, finalUrl: "https://feeds.example.com/show.xml" });
const query = new URLSearchParams({ f: "https://feeds.example.com/show.xml", eg: "words-1" });
const vtt = `WEBVTT

00:00:02.500 --> 00:00:05.000
Before the highlighted idea.

00:00:05.000 --> 00:00:08.250
The highlighted idea is right here.

00:00:08.250 --> 00:00:12.000
And this is the clear follow-up text.`;

test("publisher transcript tags survive feed parsing and prefer a timed format", () => {
  const parsed = parseFeed(feed);
  const episode = matchEpisode(parsed, "https://feeds.example.com/show.xml", { guid: "words-1" });
  assert.equal(episode.transcripts.length, 2);
  assert.equal(episode.transcripts[0].url, "https://cdn.example.com/words.vtt?x=1&y=2");
  assert.equal(chooseTranscript(episode.transcripts).format, "vtt");
  assert.equal(transcriptFormat("", "https://cdn.example.com/captions.srt"), "srt");
});

test("VTT and Podcasting 2.0 JSON become plain, timed segments", () => {
  const parsed = parseTranscript(vtt, "vtt");
  assert.equal(parsed.timed, true);
  assert.deepEqual(parsed.segments[1], { text: "The highlighted idea is right here.", start: 5, end: 8.25 });
  const json = parseTranscript(JSON.stringify({ segments: [
    { body: "First", startTime: 1.25, endTime: 2.5, speaker: "Host" },
  ] }), "json");
  assert.deepEqual(json.segments[0], { text: "First", start: 1.25, end: 2.5, speaker: "Host" });
});

test("clip metadata advertises transcripts and the transcript endpoint returns them", async () => {
  const clip = await clipEndpoint(query, { fetchImpl: feedResult });
  assert.equal((await clip.json()).hasTranscript, true);
  const response = await transcriptEndpoint(query, {
    fetchImpl: feedResult,
    transcriptFetchImpl: async address => {
      assert.equal(address, "https://cdn.example.com/words.vtt?x=1&y=2");
      return { body: vtt, finalUrl: address };
    },
  });
  assert.equal(response.status, 200);
  const transcript = await response.json();
  assert.equal(transcript.format, "vtt");
  assert.equal(transcript.language, "en");
  assert.equal(transcript.segments.length, 3);
});

test("the same-origin transcript route supports HEAD and refuses cross-origin use", async () => {
  const fetchTranscript = async address => ({ body: address.includes("show.xml") ? feed : vtt, finalUrl: address });
  const address = `https://woopod.com/api/v1/transcript?${query}`;
  const head = await handleApi(new Request(address, { method: "HEAD" }), {
    fetchImpl: feedResult, transcriptFetchImpl: fetchTranscript,
  });
  assert.equal(head.status, 200); assert.equal(await head.text(), "");
  const rejected = await handleApi(new Request(address, { headers: { origin: "https://elsewhere.example" } }), {
    fetchImpl: feedResult, transcriptFetchImpl: fetchTranscript,
  });
  assert.equal(rejected.status, 403);
});

test("clip and episode pages use the Android transcript icon and a safe transcript dialog", async () => {
  for (const page of ["c/index.html", "p/index.html"]) {
    const html = await readFile(new URL(`../${page}`, import.meta.url), "utf8");
    assert.match(html, /id="icon-transcript"/);
    assert.match(html, /M5 3h11l4 4v14H5/);
    assert.match(html, /id="open-transcript"/);
    assert.match(html, /id="transcript-dialog"/);
  }
  const script = await readFile(new URL("../player/player.mjs", import.meta.url), "utf8");
  assert.match(script, /document\.createTextNode/);
  assert.doesNotMatch(script, /transcript-copy[^\n]*innerHTML/);
  assert.match(script, /if \(request\.highlight\) queueMicrotask\(openTranscript\)/);
});
