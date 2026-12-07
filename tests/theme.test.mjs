import {test} from 'node:test';
import assert from 'node:assert/strict';
import {themeHex,themePalette,applySharedTheme,carryTheme} from '../player/theme.mjs';
test('accepts one exact RGB value and refuses injected or repeated values',()=>{
 assert.equal(themeHex('?theme=A12bCf'),'a12bcf');
 for(const q of ['','?theme=red','?theme=%23ffffff','?theme=ffffff&theme=000000','?theme=fff;display:none']) assert.equal(themeHex(q),null);
});
test('sets only safe colour properties and preserves readable button foregrounds',()=>{
 const values=new Map();const root={style:{setProperty:(k,v)=>values.set(k,v)}};
 applySharedTheme('?theme=ffffff',root);assert.equal(values.get('--accent'),'#ffffff');assert.equal(values.get('--on-accent'),'#000000');
 applySharedTheme('?theme=000000',root);assert.equal(values.get('--on-accent'),'#ffffff');assert.notEqual(values.get('--accent-text'),'#000000');
 assert.equal(themePalette('bad'),null);
});
test('keeps theme through show to episode navigation without changing identities',()=>{
 const q=carryTheme(new URLSearchParams({f:'https://example.org/feed',eg:'a&b'}),'?theme=123abc');
 assert.equal(q.get('theme'),'123abc');assert.equal(q.get('eg'),'a&b');assert.equal(q.get('f'),'https://example.org/feed');
});
