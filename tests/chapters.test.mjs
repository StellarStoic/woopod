import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseChapters} from '../server/chapters.mjs';
import {chaptersEndpoint,clipEndpoint} from '../server/api.mjs';
const feed = '<rss><channel><title>Show</title><item><title>Episode</title><guid>ep</guid><enclosure url="https://cdn.example.com/ep.mp3"/><podcast:chapters url="https://cdn.example.com/chapters.json" type="application/json+chapters"/></item></channel></rss>';
const fetchImpl = async () => ({body:feed, finalUrl:'https://example.com/feed'});
const query = new URLSearchParams({f:'https://example.com/feed',eg:'ep'});
test('chapters are advertised and fetched with a byte bound',async () => {
 assert.equal((await (await clipEndpoint(query,{fetchImpl})).json()).hasChapters,true);
 let called=false;
 const result=await chaptersEndpoint(query,{fetchImpl,chaptersFetchImpl:async (url,options)=>{
  called=true; assert.equal(url,'https://cdn.example.com/chapters.json'); assert.equal(options.maxBytes,2000000);
  return {body:JSON.stringify({chapters:[{startTime:12,title:'Second'},{startTime:0,title:'<b>First</b>'},{startTime:5,title:'hidden',showInToc:false}]})};
 }});
 assert.equal(result.status,200); assert.ok(called);
 assert.deepEqual((await result.json()).chapters,[{start:0,title:'First'},{start:12,title:'Second'}]);
});
test('refuse private chapter destinations and absent chapters',async()=>{
 let called=false;
 const result=await chaptersEndpoint(query,{fetchImpl:async()=>({body:feed.replace('https://cdn.example.com/chapters.json','https://127.0.0.1/admin'),finalUrl:'https://example.com/feed'}),chaptersFetchImpl:async()=>{called=true;}});
 assert.equal(result.status,422); assert.equal(called,false);
 assert.equal((await chaptersEndpoint(query,{fetchImpl:async()=>({body:feed.replace(/<podcast:chapters[^>]+\/>/,''),finalUrl:'https://example.com/feed'})})).status,404);
 assert.deepEqual(parseChapters([{startTime:-1},{startTime:NaN}]),[]);
 assert.throws(()=>parseChapters('{}'));
});
