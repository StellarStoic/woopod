import test from 'node:test';
import assert from 'node:assert/strict';
import {mountAudioLoading} from '../player/audio-loading.mjs';
test('loading follows readiness, buffering and failure without invoking playback',()=>{
 const audio=new EventTarget();audio.paused=true;audio.readyState=0;
 const indicator={hidden:true};const retry={hidden:true};
 const dispose=mountAudioLoading(audio,indicator,()=>{},retry);
 audio.dispatchEvent(new Event('loadstart'));assert.equal(indicator.hidden,false);
 audio.dispatchEvent(new Event('canplay'));assert.equal(indicator.hidden,true);
 audio.paused=false;audio.dispatchEvent(new Event('waiting'));assert.equal(indicator.hidden,false);
 audio.dispatchEvent(new Event('playing'));assert.equal(indicator.hidden,true);
 audio.dispatchEvent(new Event('waiting'));audio.dispatchEvent(new Event('error'));assert.equal(indicator.hidden,true);
 dispose();audio.dispatchEvent(new Event('loadstart'));assert.equal(indicator.hidden,true);
});
test('slow loading offers retry without cancelling the audio',async()=>{
 const audio=new EventTarget();const indicator={hidden:true};const retry={hidden:true};let message='';
 const dispose=mountAudioLoading(audio,indicator,m=>message=m,retry,5);
 audio.dispatchEvent(new Event('loadstart'));await new Promise(r=>setTimeout(r,15));
 assert.match(message,/keep waiting/);assert.equal(retry.hidden,false);assert.equal(indicator.hidden,false);
 dispose();
});
