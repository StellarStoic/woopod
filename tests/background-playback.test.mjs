import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BoundedPlayback} from '../player/core.mjs';
test('hidden tabs can play and clips still enforce their endpoint',async()=>{
 globalThis.document = new EventTarget(); document.hidden = true;
 globalThis.requestAnimationFrame = () => 1;
 globalThis.cancelAnimationFrame = () => {};
 class Audio extends EventTarget {
  currentTime=10; playbackRate=1; paused=true; seeking=false; readyState=4;
  async play(){this.paused=false; this.dispatchEvent(new Event('playing'));}
  pause(){this.paused=true; this.dispatchEvent(new Event('pause'));}
 }
 const audio = new Audio();
 const controller = new BoundedPlayback(audio,{start:10,end:30});
 try {
  await controller.play(); assert.equal(audio.paused,false);
  document.dispatchEvent(new Event('visibilitychange')); assert.equal(audio.paused,false);
  assert.notEqual(controller.timer,null);
  audio.currentTime=31; audio.dispatchEvent(new Event('timeupdate'));
  assert.equal(audio.paused,true); assert.equal(audio.currentTime,30);
  document.hidden=false; await controller.play(); assert.equal(audio.currentTime,10); assert.equal(audio.paused,false);
 } finally {controller.dispose();}
});
