import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanComment,boostDisplay} from '../player/boosts.mjs';
test('hide redundant audio footer without deleting links from the signed event',()=>{
 const event={content:'Hello\n\nhttps://example.com/audio.mp3'};
 assert.equal(cleanComment(event,'https://example.com/audio.mp3'),'Hello');
 assert.ok(event.content.endsWith('.mp3'));
 assert.equal(cleanComment({content:'An interesting https://other.example/page'},'https://example.com/audio.mp3'),'An interesting https://other.example/page');
 assert.equal(cleanComment({content:'Hello\nhttps://fountain.fm/episode/abc'},''),'Hello');
});
test('boostagram amount tags remain distinct from receipt confirmation',()=>{
 const post={kind:1,content:'Thanks!',tags:[['t','boostagram'],['t','value4value'],['amount','101000']]};
 assert.deepEqual(boostDisplay(post),{sats:'101',label:'Reported boost'});
 assert.equal(boostDisplay({...post,tags:[['amount','101000']]}),null);
 assert.equal(boostDisplay({...post,tags:[...post.tags.slice(0,2),['amount','1001']]}),null);
});
