import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = async path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("the homepage keeps the Android app primary and frames the browser player as a companion", async () => {
  const html = await source("index.html");
  assert.doesNotMatch(html, /<a href="c\/\?demo=1">Player preview<\/a>/);
  assert.match(html, /A browser player when a link needs one/);
  assert.match(html, /Woopod itself remains the Android listening app/);
  assert.match(html, /chapter-specific artwork and links are still planned/);
});

test("only documentation cards above 200 words receive an accessible disclosure", async () => {
  const script = await source("app.js");
  const css = await source("styles.css");
  assert.match(script, /words\.length <= 200/);
  assert.match(script, /Show full details/);
  assert.match(script, /aria-expanded/);
  assert.match(css, /\.doc-item\.has-more:not\(\.is-expanded\) p/);
  assert.match(css, /-webkit-line-clamp: 12/);
});
