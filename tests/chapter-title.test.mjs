import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseLink} from '../player/core.mjs';
test('chapter title survives independently of comment and is bounded', () => {
 const title = 'Živjo & cake + wallet <test> 🎧';
 const query = '?f=https://example.com/feed&eg=abc&s=0&e=10&ct=' + Buffer.from(title).toString('base64url');
 assert.equal(parseLink(query, 'clip').chapterTitle, title);
 assert.equal(parseLink(query, 'clip').comment, '');
 assert.throws(() => parseLink(query + 'x'.repeat(2000), 'clip'));
});
