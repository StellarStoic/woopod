import {test} from 'node:test';
import assert from 'node:assert/strict';
import {protectAccount,unlockAccount,savedPasskey,forgetPasskey} from '../player/passkeys.mjs';
test('PRF vault persists encrypted only, unlocks, detects tampering and forgets',async()=>{
 const store=new Map();globalThis.localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 globalThis.location={hostname:'play.woopod.com'};globalThis.PublicKeyCredential=class{};
 const prf=new Uint8Array(32).fill(42);
 let supported=true,cancelled=false;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{credentials:{
  create:async options=>{assert.equal(options.publicKey.authenticatorSelection.userVerification,'required');return {rawId:new Uint8Array([1,2,3]),getClientExtensionResults:()=>({prf:{enabled:supported}})};},
  get:async options=>{assert.equal(options.publicKey.rpId,'play.woopod.com');assert.equal(options.publicKey.userVerification,'required');if(cancelled)throw new DOMException('cancelled','NotAllowedError');return {getClientExtensionResults:()=>supported?{prf:{results:{first:prf}}}:{}};}
 }}});
 const key=new Uint8Array(32).fill(7),pub='a'.repeat(64);
 await protectAccount(key,pub);assert.equal(savedPasskey().pubkey,pub);
 assert.equal([...store.values()][0].includes('nsec'),false);
 assert.deepEqual((await unlockAccount()).secret,key);
 await assert.rejects(()=>protectAccount(key,pub),/already saved/);
 cancelled=true;await assert.rejects(()=>unlockAccount(),/cancelled/);cancelled=false;
 const stored=[...store.entries()][0];const record=JSON.parse(stored[1]);record.pubkey='b'.repeat(64);store.set(stored[0],JSON.stringify(record));
 await assert.rejects(()=>unlockAccount(),/Could not unlock/);
 forgetPasskey();assert.equal(savedPasskey(),null);
 supported=false;await assert.rejects(()=>protectAccount(key,pub),/does not support/);assert.equal(store.size,0);
});
