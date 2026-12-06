import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SIGNER_RELAYS,connectionError} from '../player/account-connection.mjs';
test('QR transport is redundant and connection failures are actionable',()=>{
 assert.ok(new Set(SIGNER_RELAYS).size>=2);
 assert.ok(SIGNER_RELAYS.every(r=>new URL(r).protocol==='wss:'));
 assert.match(connectionError(new Error('subscription closed before connection was established.')),/generate a new QR/i);
 assert.match(connectionError({name:'TimeoutError'}),/timed out/i);
});
