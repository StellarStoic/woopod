import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLink,StitchedPlayback} from '../player/core.mjs';
globalThis.cancelAnimationFrame ||= ()=>{};
const query='?f=https%3A%2F%2Fexample.org%2Ffeed&eg=id&s=40&e=50&r=40,50;10,20';
test('range parser preserves selection order and refuses malformed sequences',()=>{
 assert.deepEqual(parseLink(query,'clip').ranges,[{start:40,end:50},{start:10,end:20}]);
 for(const r of ['2,1;3,4','1,2','1,x;2,3']) assert.throws(()=>parseLink(query.replace('40,50;10,20',r),'clip'));
 assert.throws(()=>parseLink(query,'episode'));
});
test('stitched playback skips gaps, supports backwards order and uses a summed seek timeline',()=>{
 const audio={currentTime:40,seeking:false,paused:false,playbackRate:1,addEventListener(){},removeEventListener(){},pause(){this.paused=true;},async play(){this.paused=false;}};
 const c=new StitchedPlayback(audio,[{start:40,end:50},{start:10,end:20}]);
 assert.equal(c.end,20);audio.currentTime=50;c.enforce();assert.equal(audio.currentTime,10);assert.equal(c.position,10);
 c.seek(15);assert.equal(audio.currentTime,15);assert.equal(c.position,15);
 c.seek(3);assert.equal(audio.currentTime,43);assert.equal(c.position,3);
 c.seek(20);c.enforce();assert.equal(audio.paused,true);assert.equal(c.position,20);
 c.seek(0);assert.equal(audio.currentTime,40);c.dispose();
});
