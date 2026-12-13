import test from 'node:test';import assert from 'node:assert/strict';import {clipSharer} from '../player/clip-sharer.mjs';
test('safe attribution survives Unicode and URL-special characters',()=>{
 const q=new URLSearchParams({by:'Anže & <friend> + 🎧',ln:'User@Example.com'});
 assert.deepEqual(clipSharer(q.toString()),{name:'Anže & <friend> + 🎧',address:'user@example.com'});
 assert.equal(clipSharer(q+'&ln=attacker@example.com'),null);
 for(const ln of ['javascript:evil','a@localhost','a@host.onion','a@example.com?amount=1'])assert.equal(clipSharer(new URLSearchParams({by:'name',ln})),null);
});
