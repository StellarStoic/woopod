import {test} from 'node:test';
import assert from 'node:assert/strict';
import {admissionEndpoint} from '../server/admission.mjs';
const request=(origin='https://play.woopod.com',event={})=>new Request('https://play.woopod.com/api/v1/admission',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(event)});
test('admission requires POST, correct origin, configured key and valid message',async()=>{
 assert.equal((await admissionEndpoint(new Request('https://play.woopod.com/api/v1/admission'))).status,405);
 assert.equal((await admissionEndpoint(request('https://evil.example'))).status,403);
 assert.equal((await admissionEndpoint(request())).status,503);
 assert.equal((await admissionEndpoint(request(),{WOOPOD_APP_KEY_PEM:'invalid'})).status,400);
 const key=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const der=await crypto.subtle.exportKey('pkcs8',key.privateKey);
 const pem='-----BEGIN PRIVATE KEY-----\n'+Buffer.from(der).toString('base64')+'\n-----END PRIVATE KEY-----';
 const event={pubkey:'a'.repeat(64),created_at:Math.floor(Date.now()/1000),kind:1,tags:[],content:'test'};
 assert.equal((await admissionEndpoint(request(undefined,event),{WOOPOD_APP_KEY_PEM:pem})).status,503,'untrusted app key must be refused');
});
