import { applySharedTheme, carryTheme } from '../player/theme.mjs';
import {mountConversation} from '../player/conversation.mjs';
import { mountDescription } from '../player/description.mjs';
import { publicUrl, resolverError } from '../player/core.mjs';
import { addHistory, setupLikeButton, mountLibraryModal } from '../player/library.mjs';
const $ = id => document.getElementById(id);
const url = new URL(location.href);
applySharedTheme(url.search);
let commentsMounted=false;
let feed, nextOffset = null, loaded = 0, expectedTotal = null;
function text(value) {
  const t = document.createElement('template'); t.innerHTML = String(value || '');
  return (t.content.textContent || '').replace(/\s*\n\s*/g, '\n').trim();
}
function episodeLink(item, show) {
  if (!['eg', 'ea', 'eu'].includes(item.identitySource) || !item.identity) return null;
  const q = carryTheme(new URLSearchParams({f: feed}),url.search);
  if (show.podcastGuid) q.set('pg', show.podcastGuid);
  q.set(item.identitySource, item.identity);
  if (new TextEncoder().encode(q.toString()).length > 2048) return null;
  return `../p/?${q}`;
}
function render(show, append = false) {
  $('title').textContent = show.title || 'Podcast';
  document.title = `${show.title || 'Podcast'} · woopod`;
  if(!commentsMounted && $('conversation') && $('open-conversation')){
    mountConversation({request:{mode:'show',feed},metadata:{podcastGuid:show.podcastGuid,podcast:show.title,title:show.title,feed},shareUrl:()=>location.href});
    $('open-conversation').disabled=false;commentsMounted=true;
  }
  mountDescription($('open-description'), show.title || 'Podcast', show.descriptionHtml || show.description);
  if (show.artwork) try { $('cover').src = publicUrl(show.artwork); } catch {}
  $('cover').onerror = () => { $('cover').onerror = null; $('cover').src = '../assets/app-icon-dark.png'; };
  const list = Array.isArray(show.episodes) ? show.episodes : [];
  const container = $('episode-list'); if (!append) { container.replaceChildren(); loaded = 0; }
  const startIndex = loaded; loaded += list.length;
  expectedTotal = Number.isSafeInteger(show.total) && show.total >= loaded ? show.total : null;
  nextOffset = Number.isSafeInteger(show.nextOffset) && show.nextOffset === loaded ? show.nextOffset : null;
  $('more').hidden = nextOffset === null;
  $('count').textContent = expectedTotal !== null && expectedTotal > loaded ? `${loaded} of ${expectedTotal} episodes` : `${loaded} ${loaded === 1 ? 'episode' : 'episodes'}`;
  list.forEach((item, index) => {
    const details = document.createElement('details'), summary = document.createElement('summary');
    const number = document.createElement('span'); number.className = 'num'; number.textContent = item.number ? `#${item.number}` : String(startIndex + index + 1).padStart(2, '0');
    const title = document.createElement('span'); title.className = 'episode-title'; title.textContent = item.title || 'Untitled episode';
    const plus = document.createElement('span'); plus.className = 'plus'; plus.setAttribute('aria-hidden', 'true'); plus.textContent = '+';
    summary.append(number, title, plus); details.append(summary);
    const body = document.createElement('div'); body.className = 'details';
    const description = document.createElement('p'); description.textContent = text(item.description) || 'Listen to the full episode.'; body.append(description);
    if (item.date) { const date = document.createElement('p'); date.textContent = item.date; body.append(date); }
    const href = show.demo ? '../p/?demo=1' : episodeLink(item, show);
    if (href) { const a = document.createElement('a'); a.className = 'listen'; a.href = href; a.textContent = '▶  Listen to episode'; body.append(a); }
    else { const p = document.createElement('p'); p.textContent = 'This episode cannot be opened from the feed.'; body.append(p); }
    details.append(body); container.append(details);
  });
  $('status').textContent = list.length ? '' : 'No playable episodes are available in this feed.';
}
async function load(offset = 0) {
  $('retry').hidden = true; $('status').textContent = 'Finding the podcast…';
  try {
    if (url.search === '?demo=1') { render({demo:true, title:'A little room to listen.', description:'Conversations that stay with you. A quiet corner for curious minds.', episodes:[{title:'A voice worth hearing',description:'An original sound sample to explore the Woopod player.'},{title:'Make room for a new idea',description:'Open an episode and enjoy the full player.'}]}); return; }
    if (new TextEncoder().encode(url.search.slice(1)).length > 2048) throw new Error('This podcast link is too long.');
    const q = url.searchParams;
    if ([...q.keys()].length !== 1 || q.getAll('f').length !== 1) throw new Error('This link needs one podcast feed.');
    feed = q.get('f'); publicUrl(feed); $('feed').href = feed; $('feed').hidden = false;
    const params = new URLSearchParams({f:feed}); if (offset) params.set('offset', String(offset));
    const response = await fetch(`../api/v1/show?${params}`, {headers:{Accept:'application/json'}, signal:AbortSignal.timeout(22000), referrerPolicy:'no-referrer'});
    if (!response.ok) throw new Error(resolverError(await response.json().catch(() => ({}))));
    const show = await response.json();
    if (!show || typeof show.title !== 'string' || !Array.isArray(show.episodes)) throw new Error('The podcast details are incomplete.');
    render(show, offset > 0);
    if (offset === 0) {
      const item = { url: location.href, title: show.title, podcast: 'Podcast', mode: 'show', artwork: show.artwork || '', feed };
      addHistory(item);
      setupLikeButton(item);
    }
  } catch (e) {
    $('status').textContent = e.name === 'TimeoutError' ? 'The podcast took too long to load.' : e.message;
    $('retry').hidden = !feed;
  }
}
$('retry').addEventListener('click', () => load(0));
$('more').addEventListener('click', async () => { if (nextOffset === null) return; $('more').disabled = true; try { await load(nextOffset); } finally { $('more').disabled = false; } });
mountLibraryModal();
load();
