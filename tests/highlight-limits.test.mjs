import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLink} from '../player/core.mjs';
const base='?f=https%3A%2F%2Fexample.org%2Ffeed&eg=id&s=0&e=10&h=';
const encode=s=>Buffer.from(s).toString('base64url');
test('single words and 500 Unicode highlight characters round trip',()=>{
 for(const text of ['word','x'.repeat(500),'🎧'.repeat(500)]) assert.equal(parseLink(base+encode(text),'clip').highlight,text);
 assert.throws(()=>parseLink(base+encode('x'.repeat(501)),'clip'));
 assert.throws(()=>parseLink(base+encode('word')+'&c='+encode('x'.repeat(281)),'clip'));
 assert.throws(()=>parseLink(base+encode('word')+'&extra='+'x'.repeat(5120),'clip'));
});
