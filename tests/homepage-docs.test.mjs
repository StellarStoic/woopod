import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { previewEnd } from "../doc-details.mjs";

const source = async path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("the homepage keeps the Android app primary and frames the browser player as a companion", async () => {
  const html = await source("index.html");
  assert.doesNotMatch(html, /<a href="c\/\?demo=1">Player preview<\/a>/);
  assert.match(html, /A browser player when a link needs one/);
  assert.match(html, /Woopod itself remains the Android listening app/);
  assert.match(await source("docs/index.html"), /Chapters can show publisher artwork and open their associated links/);
});

test("a collapsed preview contains exactly 69 words and does not collapse shorter descriptions", () => {
  for (const count of [0, 1, 68, 69]) assert.equal(previewEnd(Array(count).fill("word").join(" ")), null);
  const text = "  " + Array.from({ length: 75 }, (_, i) => `beseda${i + 1}`).join("\n ");
  const end = previewEnd(text);
  assert.equal(text.slice(0, end).match(/\S+/gu).length, 69);
  assert.match(text.slice(0, end), /beseda69$/);
  assert.match(text.slice(end), /^\s+beseda70/);
  assert.equal(previewEnd("one two three four", 3), 13);
});

test("disclosures preserve linked markup, are keyboard accessible, and expand search results", async () => {
  const script = await source("docs/guide.js");
  const details = await source("doc-details.mjs");
  const css = await source("styles.css");
  assert.match(script, /setupDocDetails\(items\)/);
  assert.match(script, /setDocExpanded\(item, true\)/);
  assert.match(details, /range\.cloneContents\(\)/);
  assert.match(details, /aria-expanded/);
  assert.match(details, /aria-controls/);
  assert.match(details, /copy\.hidden = !expanded/);
  assert.match(css, /\.doc-item p\[hidden\]/);
  assert.doesNotMatch(css, /-webkit-line-clamp: 12/);
});

test("the presentation uses current heart and funding icons and keeps amounts in payment review", async () => {
  const html = await source("docs/index.html");
  assert.doesNotMatch(html, /1% minimum|Boost with a message sits beside Boost/);
  assert.match(html, /review the recipients and amounts before confirming/i);
  for (const name of ["funding-lightning", "funding-bitcoin", "funding-paypal", "funding-kofi", "funding-patreon", "funding-buymeacoffee", "funding-githubsponsors", "funding-liberapay", "funding-stripe", "funding-globe", "highlighter", "status"]) {
    assert.ok(html.includes(`id="i-${name}"`), name);
    assert.ok(html.includes(`href="#i-${name}"`), name);
  }
  assert.match(html, /A broken heart means/);
  assert.match(html, /Streaming on mobile data/);
});

test("Android downloads are live and only Zapstore is pending", async () => {
  const page = await source("index.html");
  assert.doesNotMatch(page, /coming-soon-overlay/i);
  assert.ok(page.includes('href="https://github.com/StellarStoic/woopod-releases/releases/latest/download/Woopod.apk"'));
  const config = page.match(/obtainium:\/\/app\/([^"]+)/)[1];
  assert.equal(JSON.parse(decodeURIComponent(config)).id, "dev.woopod");
  assert.match(page, /<button [^>]*zapstore-badge[^>]*disabled>[\s\S]*?Coming soon<\/small>Zapstore/);
});

test("Player leads the homepage and the theme preview shows all five Library filters", async () => {
  const html = await source("index.html");
  const player = html.indexOf('class="device player-demo"');
  const library = html.indexOf('class="device library-demo"');
  assert.ok(player >= 0 && library > player);
  assert.match(html.slice(player, library), /mini-actions.*#i-favourite/);
  assert.match(html.slice(library), /mock-filters.*Podcasts.*Radio.*Local.*Audiobooks.*Media servers/);
  assert.match(html.slice(library), /#i-folder-music[\s\S]*#i-file-music/);
});

test("documentation lives on its own page with working topic anchors", async () => {
  const home = await source("index.html");
  const guide = await source("docs/index.html");
  assert.match(home, /href="docs\/"/);
  assert.match(home, /href="docs\/#icons"/);
  assert.doesNotMatch(home, /class="doc-item"/);
  assert.ok((guide.match(/class="doc-item"/g) || []).length >= 67);
  for (const [, id] of guide.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(guide.includes('id="' + id + '"'), id);
  }
});

test("listener pages describe current actions without release numbers or development labels", async () => {
  for (const path of ["index.html", "docs/index.html"]) {
    const copy = (await source(path)).replace(/<[^>]*>/g, " ");
    assert.doesNotMatch(copy, /\b\d+\.\d+\.\d+\b|\b(?:dev|android) preview\b|preview documentation|\broadmap\b|\bfuture work\b/i);
  }
});

test("Nostr reference links each NIP to its own specification and lists event kinds", async () => {
  const page = await source("docs/index.html");
  assert.match(page, /href="#nostr"/);
  const section = page.split('<section id="nostr">')[1].split('</section>')[0];
  const links = [...section.matchAll(/href="https:\/\/github\.com\/nostr-protocol\/nips\/blob\/master\/(\d+)\.md">NIP-(\d+)<\/a>/g)];
  assert.equal(links.length, section.match(/NIP-\d+/g).length);
  for (const [, file, number] of links) assert.equal(file, number);
  const kinds = [...section.matchAll(/<strong>Kinds? ([\d, ]+)<\/strong>/g)].flatMap(m => m[1].split(", ").map(Number));
  assert.deepEqual([...new Set(kinds)].sort((a,b) => a-b), [0,1,5,7,1111,9734,9735,9802,13194,23194,23195,24133,30023,30078,30315]);
});

test("the Library guide explains server access, independent book speeds and backups", async () => {
  const guide = await source("docs/index.html");
  assert.match(await source("index.html"), /href="docs\/#media-servers"/);
  for (const id of ["connect-server", "server-routes", "find-server", "server-files", "manage-servers", "book-speed"]) {
    assert.ok(guide.includes('id="' + id + '"'));
  }
  assert.match(guide, /Streaming from a server/);
  assert.match(guide, /server file action order and playback speed for each audiobook/);
});
