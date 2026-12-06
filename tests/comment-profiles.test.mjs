import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseProfile} from '../player/profiles.mjs';
const fixtures=JSON.parse(readFileSync(new URL('./profile-events.json',import.meta.url)));
test('signed profiles retain name/NIP05 and accept only safe avatar URLs',()=>{
 assert.deepEqual(parseProfile(fixtures[0]),{name:'Živa',nip05:'ziva@example.com',picture:'https://example.com/avatar.png'});
 assert.deepEqual(parseProfile(fixtures[1]),{name:'',nip05:'fallback@example.com',picture:''});
 assert.equal(parseProfile({...fixtures[0],content:'{"name":"forged"}'}),null);
});
