import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profileContent} from '../player/profile.mjs';
test('matches Android profile style and uses a separate encoded seed',()=>{
 const p=profileContent('  Živa  ','random&seed');
 assert.equal(p.name,'Živa');assert.equal(p.about,'#woopod clan');
 const url=new URL(p.picture);assert.equal(url.pathname,'/10.x/stack/png');assert.equal(url.searchParams.get('seed'),'random&seed');assert.equal(url.searchParams.get('size'),'256');
 assert.throws(()=>profileContent('','seed'));assert.throws(()=>profileContent('a'.repeat(51),'seed'));
});
