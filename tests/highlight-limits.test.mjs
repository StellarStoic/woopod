import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLink} from '../player/core.mjs';
const base='?f=https%3A%2F%2Fexample.org%2Ffeed&eg=id&s=0&e=10&h=';
const encode=s=>Buffer.from(s).toString('base64url');
test('single words and 1000 Unicode highlight characters round trip',()=>{
 for(const text of ['word','x'.repeat(1000),'🎧'.repeat(1000)]) assert.equal(parseLink(base+encode(text),'clip').highlight,text);
 assert.throws(()=>parseLink(base+encode('x'.repeat(1001)),'clip'));
 assert.throws(()=>parseLink(base+encode('word')+'&c='+encode('x'.repeat(281)),'clip'));
 assert.throws(()=>parseLink(base+encode('word')+'&extra='+'x'.repeat(8192),'clip'));
});
