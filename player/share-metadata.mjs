// Server-side share cards. The resolver is supplied by the host; this module never fetches URLs.
// play.woopod.com is the player origin: history, favourites and same-origin storage live there, so a
// shared link and its canonical address must name it rather than the apex.
const ORIGIN = 'https://play.woopod.com';
const FALLBACK_IMAGE = `${ORIGIN}/assets/app-icon-dark.png`;
const START = '<!-- WOOPOD_SHARE_META_START -->';
const END = '<!-- WOOPOD_SHARE_META_END -->';
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
const limit = (s, n) => Array.from(s).length > n ? Array.from(s).slice(0, n - 1).join('') + '…' : s;
const escape = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;');
function imageUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash || u.hostname === 'localhost' || u.hostname.endsWith('.localhost') || /^\[/.test(u.hostname) || /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) return FALLBACK_IMAGE;
    return u.href;
  } catch { return FALLBACK_IMAGE; }
}
function comment(value, maxPoints = 280, maxBytes = 1024) {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > Math.ceil(maxBytes * 4 / 3)) return '';
  try {
    const raw = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    const text = new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from(raw, c => c.charCodeAt(0)));
    return raw.length <= maxBytes && Array.from(text).length <= maxPoints ? clean(text) : '';
  } catch { return ''; }
}
function timestamp(value) {
  if (!/^\d+(?:\.\d{1,3})?$/.test(value || '')) return '';
  const n = Number(value);
  if (!Number.isSafeInteger(Math.floor(n)) || n > 31536000) return '';
  const seconds = Math.floor(n), hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60;
  return (hours ? `${hours}:${String(minutes).padStart(2, '0')}` : String(minutes)) + ':' + String(seconds % 60).padStart(2, '0');
}
// A stitched clip's `r` is authoritative once present, so the card parses it with the same rules the
// player applies: decimal seconds with at most three places, end after start, at least two ranges.
// Anything else yields null, and the card then claims no range at all — never the first s/e segment,
// which would advertise a clip the player refuses to play.
const MAX_STITCHED_RANGES = 32;
const MAX_STITCHED_SECONDS = 86400;
function duration(total) {
  const whole = Math.round(total), hours = Math.floor(whole / 3600), minutes = Math.floor(whole / 60) % 60;
  return (hours ? `${hours}:${String(minutes).padStart(2, '0')}` : String(minutes)) + ':' + String(whole % 60).padStart(2, '0');
}
export function stitchedRanges(value) {
  if (typeof value !== 'string' || !value) return null;
  const pairs = value.split(';');
  if (pairs.length < 2 || pairs.length > MAX_STITCHED_RANGES) return null;
  let total = 0;
  for (const pair of pairs) {
    const parts = pair.split(',');
    if (parts.length !== 2) return null;
    if (!parts.every(p => /^\d+(?:\.\d{1,3})?$/.test(p))) return null;
    const start = Number(parts[0]), end = Number(parts[1]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
    total += end - start;
  }
  if (!Number.isFinite(total) || total <= 0 || total > MAX_STITCHED_SECONDS) return null;
  return {count: pairs.length, total};
}
export function shareMetadata(requestUrl, episode = null) {
  const u = new URL(requestUrl, ORIGIN);
  // /r is a live radio station: no feed, no episode, no resolver — the query is the whole story
  const mode = /^\/c\/?$/.test(u.pathname) ? 'clip' : /^\/show\/?$/.test(u.pathname) ? 'show' : /^\/r\/?$/.test(u.pathname) ? 'radio' : 'episode';
  // radio keeps its trailing slash: the app emits /r/?… and the canonical card must not renounce it
  const path = mode === 'clip' ? '/c' : mode === 'show' ? '/show' : mode === 'radio' ? '/r/' : '/p';
  const validQuery = new TextEncoder().encode(u.search.slice(1)).length <= 8192 && [...u.searchParams.keys()].every(k => u.searchParams.getAll(k).length === 1);
  const q = validQuery ? u.searchParams : new URLSearchParams();
  const title = limit(clean(episode?.title || (q.has('audio') ? q.get('title') : '')), 150);
  const podcast = limit(clean(episode?.podcast || (q.has('audio') ? q.get('podcast') : '')), 100);
  const heading = mode === 'radio'
    ? (title ? limit(`${title} · Radio`, 200) : 'Live radio, shared with Woopod')
    : title ? limit([title, podcast].filter(Boolean).join(' · '), 200) : 'A good listen, shared with Woopod';
  const start = timestamp(q.get('s')), end = timestamp(q.get('e'));
  const plainRange = start && end && Number(q.get('e')) > Number(q.get('s')) ? ` · ${start}–${end}` : '';
  // A stitched link carries ordered ranges that the first s/e only seed. When `r` is present it decides
  // the wording: a valid sequence is summarised by its range count and summed duration, and an invalid
  // one produces no range text at all rather than quietly falling back to the first segment.
  const stitched = mode === 'clip' && q.has('r') ? stitchedRanges(q.get('r')) : null;
  const range = mode === 'clip' && q.has('r')
    ? (stitched ? ` · ${stitched.count} ranges · ${duration(stitched.total)}` : '')
    : plainRange;
  const note = mode === 'clip' ? comment(q.get('c')) : '';
  const highlight = mode === 'clip' ? comment(q.get('h'), 1000, 4096) : '';
  const description = mode === 'radio'
    ? (title ? limit(`Listen to ${title} live on Woopod.`, 220) : 'Listen to a live radio station on Woopod.')
    : mode === 'show' ? limit(clean(episode?.description) || 'Discover this podcast on Woopod.', 220) : limit(highlight ? `“${highlight}”${note ? ` — ${note}` : ''}${range}` : note ? `“${note}”${range}` : `${mode === 'clip' ? 'Listen to a clip' : 'Listen to this episode'}${podcast ? ` from ${podcast}` : ''} on Woopod${mode === 'clip' ? range : ''}.`, 220);
  return { title: heading, description, image: imageUrl(episode?.artwork), url: ORIGIN + path + (validQuery ? u.search : '') };
}
export function renderShareMetadata(html, metadata) {
  if (!html.includes(START) || !html.includes(END) || html.indexOf(START) > html.indexOf(END)) throw new Error('Missing share metadata markers');
  const meta = (key, name, value) => `<meta ${key}="${name}" content="${escape(value)}">`;
  const tags = [meta('name','description',metadata.description), meta('property','og:type','website'), meta('property','og:site_name','Woopod'), meta('property','og:title',metadata.title), meta('property','og:description',metadata.description), meta('property','og:url',metadata.url), meta('property','og:image',metadata.image), meta('property','og:image:alt', 'Podcast artwork'), meta('name','twitter:card','summary_large_image'), meta('name','twitter:title',metadata.title), meta('name','twitter:description',metadata.description), meta('name','twitter:image',metadata.image)].join('\n  ');
  return html.slice(0, html.indexOf(START)) + START + '\n  ' + tags + '\n  ' + html.slice(html.indexOf(END));
}
