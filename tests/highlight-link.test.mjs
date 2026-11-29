import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLink } from '../player/core.mjs';
import { shareMetadata } from '../player/share-metadata.mjs';

const encoded = text => Buffer.from(text, 'utf8').toString('base64url');
const query = `?f=https%3A%2F%2Ffeeds.example.com%2Fshow.xml&eg=episode&s=40&e=52&h=${encoded('A highlighted transcript moment.')}&c=${encoded('This changed how I think about it.')}`;

test('highlight clip links keep transcript text and author comment separate', () => {
  const parsed = parseLink(query, 'clip');
  assert.equal(parsed.highlight, 'A highlighted transcript moment.');
  assert.equal(parsed.comment, 'This changed how I think about it.');
  assert.equal(parsed.start, 40); assert.equal(parsed.end, 52);
  assert.throws(() => parseLink(`?audio=https%3A%2F%2Fcdn.example.com%2Fa.mp3&h=${encoded('no')}`, 'episode'), /clip link/);
});

test('highlight share cards lead with the quoted transcript and optional comment', () => {
  const metadata = shareMetadata(`https://play.woopod.com/c${query}`, { title: 'Episode', podcast: 'Show' });
  assert.match(metadata.description, /A highlighted transcript moment/);
  assert.match(metadata.description, /This changed how I think/);
  assert.match(metadata.description, /0:40–0:52/);
});

test('the clip page has distinct safe text containers for highlight and comment', () => {
  const html = readFileSync(new URL('../c/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="highlight"/); assert.match(html, /id="quote"/);
  assert.match(readFileSync(new URL('../player/player.mjs', import.meta.url), 'utf8'), /\.textContent = request\.highlight/);
});
