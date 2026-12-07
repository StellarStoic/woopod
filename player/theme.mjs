// A share's accent is presentation data only. Never persist it or interpolate arbitrary CSS.
export function themeHex(search) {
  const q = new URLSearchParams(search);
  const value = q.get('theme');
  return q.getAll('theme').length === 1 && /^[0-9a-f]{6}$/i.test(value || '') ? value.toLowerCase() : null;
}
const rgb = hex => [0,2,4].map(i => parseInt(hex.slice(i,i+2),16));
const luminance = values => values.map(v => {v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
const hexOf = values => values.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
export function themePalette(hex) {
  if(!/^[0-9a-f]{6}$/i.test(hex || '')) return null;
  const values=rgb(hex), light=luminance(values), ground=luminance(rgb('0d100e'));
  let text=values;
  for(let amount=0;(luminance(text)+.05)/(ground+.05)<4.5 && amount<=1;amount+=.05) text=values.map(v=>v+(255-v)*amount);
  return {accent:`#${hex.toLowerCase()}`,text:`#${hexOf(text)}`,onAccent:(light+.05)/.05 >= 4.5?'#000000':'#ffffff'};
}
export function applySharedTheme(search, root = document.documentElement) {
  const hex=themeHex(search); if(!hex) return;
  const palette=themePalette(hex);
  root.style.setProperty('--accent',palette.accent);
  root.style.setProperty('--accent-text',palette.text);
  root.style.setProperty('--on-accent',palette.onAccent);
  root.style.setProperty('--green',palette.accent);
}
export function carryTheme(query, search) {
  const hex=themeHex(search); if(hex) query.set('theme',hex);
  return query;
}
