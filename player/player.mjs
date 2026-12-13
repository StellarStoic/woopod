import { applySharedTheme } from './theme.mjs';
import { mountChapters } from './chapters.mjs';
import { mountDescription } from './description.mjs';
import { mountConversation } from './conversation.mjs';
import { parseLink, publicUrl, radioUrl, bounds, timecode, BoundedPlayback, StitchedPlayback, resolverError } from './core.mjs';
import { addHistory, setupLikeButton, mountLibraryModal } from './library.mjs';

const $ = id => document.getElementById(id);
const audio = $('audio');
const mode = document.body.dataset.mode;
const page = new URL(location.href);
applySharedTheme(page.search);
let request, controller, durationTimer, initialized = false;
let transcriptPromise = null, transcriptRows = [], activeTranscriptRow = null;
const status = (message, error = false) => { $('status').textContent = message; $('status').classList.toggle('error', error); };
const controlLabel=(id,label)=>{const control=$(id);control.setAttribute('aria-label',label);control.title=label;};
const icon = (id, name) => $(id).querySelector('use').setAttribute('href', `#icon-${name}`);
const showLink = (id, value, validate = publicUrl) => {
  if (!value) return;
  try { $(id).href = validate(value); $(id).hidden = false; } catch { /* Never turn unsafe publisher metadata into a link. */ }
};
function renderPosition() {
  if (!controller) return;
  const { start, end } = controller;
  const time = Math.min(end, Math.max(start, controller.position ?? audio.currentTime));
  $('seek').value = String(time);
  $('seek').setAttribute('aria-valuetext', `${timecode(time)} of ${timecode(end)}`);
  $('timeline').style.setProperty('--progress', `${100 * (time - start) / (end - start)}%`);
  $('current').textContent = timecode(time);
  $('remaining').textContent = `−${timecode(end - time)}`;
  icon('play', audio.paused ? 'play' : 'pause');
  controlLabel('play', audio.paused ? (time >= end ? 'Replay' : 'Play') : 'Pause');
  updateTranscriptPosition(audio.currentTime);
}
function showError(message) {
  clearTimeout(durationTimer);
  if(typeof loadingIndicator !== 'undefined') loadingIndicator.hidden=true;
  if (controller) { controller.dispose(); controller = null; }
  status(message, true);
  for (const id of ['play', 'restart', 'back', 'forward', 'seek']) $(id).disabled = true;
  $('retry').hidden = !audio.src && !request?.feed;
}
const retry = document.createElement('button');
retry.id = 'retry'; retry.className = 'retry'; retry.hidden = true; retry.textContent = 'Try again';
$('status').after(retry);
retry.addEventListener('click', () => location.reload());
const loadingIndicator=document.createElement('div');
loadingIndicator.className='audio-loading';loadingIndicator.hidden=true;
loadingIndicator.setAttribute('role','status');loadingIndicator.setAttribute('aria-live','polite');
const loadingGlyph=document.createElement('span');loadingGlyph.className='audio-loading-glyph';loadingGlyph.setAttribute('aria-hidden','true');
loadingIndicator.append(loadingGlyph,document.createTextNode('Loading audio…'));
const audioStatus=document.createElement('div');audioStatus.className='audio-status';
$('status').before(audioStatus);audioStatus.append(loadingIndicator,$('status'));
let disposeAudioLoading=()=>{};
import('./audio-loading.mjs').then(({mountAudioLoading})=>{
  disposeAudioLoading=mountAudioLoading(audio,loadingIndicator,status,retry);
  if(audio.src && audio.readyState<2)audio.dispatchEvent(new Event('loadstart'));
}).catch(()=>{loadingIndicator.hidden=true;});

function transcriptQuery() {
  const query = new URLSearchParams();
  for (const key of ['f', 'pg', 'eg', 'ea', 'eu']) if (request?.query?.has(key)) query.set(key, request.query.get(key));
  const language = document.documentElement.lang;
  if (language) query.set('lang', language);
  return query;
}

function highlightedParts(text, selected) {
  const ranges = [];
  const lower = text.toLowerCase();
  for (const excerpt of String(selected || '').split(/\n+/).map(value => value.trim()).filter(Boolean)) {
    const needle = excerpt.toLowerCase();
    let at = 0;
    while ((at = lower.indexOf(needle, at)) >= 0) { ranges.push([at, at + needle.length]); at += Math.max(1, needle.length); }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  return ranges.reduce((merged, range) => {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]); else merged.push(range);
    return merged;
  }, []);
}

function appendTranscriptText(parent, text) {
  const ranges = highlightedParts(text, request?.highlight);
  if (!ranges.length) { parent.textContent = text; return false; }
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) parent.append(document.createTextNode(text.slice(cursor, start)));
    const mark = document.createElement('mark'); mark.textContent = text.slice(start, end); parent.append(mark);
    cursor = end;
  }
  if (cursor < text.length) parent.append(document.createTextNode(text.slice(cursor)));
  return true;
}

function renderTranscript(data) {
  const copy = $('transcript-copy'); copy.replaceChildren(); transcriptRows = []; activeTranscriptRow = null;
  let firstHighlight = null;
  data.segments.forEach((segment, index) => {
    const row = document.createElement('article'); row.className = 'transcript-row';
    if (Number.isFinite(segment.start)) {
      const seek = document.createElement('button'); seek.type = 'button'; seek.className = 'transcript-time';
      seek.textContent = timecode(segment.start); seek.setAttribute('aria-label', `Play from ${timecode(segment.start)}`);
      seek.addEventListener('click', () => {
        if (!controller) { status('The episode is still loading. Try this time again in a moment.'); return; }
        if(controller.seekSource) controller.seekSource(segment.start); else controller.seek(segment.start); controller.play();
      }); row.append(seek);
    }
    const words = document.createElement('p');
    if (segment.speaker) { const speaker = document.createElement('strong'); speaker.textContent = `${segment.speaker} `; words.append(speaker); }
    const text = document.createElement('span');
    if (appendTranscriptText(text, segment.text)) { row.classList.add('contains-highlight'); firstHighlight ||= row; }
    words.append(text); row.append(words); copy.append(row);
    transcriptRows.push({ row, start: Number.isFinite(segment.start) ? segment.start : null,
      end: Number.isFinite(segment.end) ? segment.end : null, index });
  });
  $('transcript-status').textContent = data.timed
    ? 'Tap a time to listen from that point.' : 'Publisher transcript · timing is not included.';
  if(request.highlight && (firstHighlight || copy.firstElementChild)) centreTranscriptRow(firstHighlight || copy.firstElementChild);
  updateTranscriptPosition(audio.currentTime);
}

function updateTranscriptPosition(time) {
  if (!$('transcript-dialog') || $('transcript-dialog').hidden || !transcriptRows.length) return;
  const next = transcriptRows.find(item => item.start !== null && time >= item.start
    && time < (item.end ?? transcriptRows[item.index + 1]?.start ?? Infinity));
  if (next === activeTranscriptRow) return;
  activeTranscriptRow?.row.classList.remove('is-current'); next?.row.classList.add('is-current'); activeTranscriptRow = next;
  if(next) centreTranscriptRow(next.row);
}

async function loadTranscript() {
  if (transcriptPromise) return transcriptPromise;
  transcriptPromise = (async () => {
    $('transcript-status').textContent = 'Loading the publisher transcript…';
    const response = await fetch(new URL(`../api/v1/transcript?${transcriptQuery()}`, location.href), {
      signal: AbortSignal.timeout(22000), headers: { Accept: 'application/json' }, referrerPolicy: 'no-referrer'
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(resolverError(body));
    renderTranscript(body); return body;
  })().catch(error => {
    transcriptPromise = null;
    $('transcript-status').textContent = error.name === 'TimeoutError'
      ? 'The publisher transcript took too long to load.' : error.message;
    $('transcript-status').classList.add('error');
    throw error;
  });
  return transcriptPromise;
}

function centreTranscriptRow(row) {
  const copy = $('transcript-copy');
  const target = row.getBoundingClientRect().top - copy.getBoundingClientRect().top + copy.scrollTop - (copy.clientHeight - row.clientHeight) / 2;
  copy.scrollTo({top:Math.max(0,target),behavior:'smooth'});
}
function closeTranscript() {
  const panel = $('transcript-dialog'); if(panel) { if(panel.tagName==='DIALOG') panel.close(); panel.hidden = true; }
  document.querySelector('.art-side')?.classList.remove('show-transcript');
  document.querySelector('.player-shell')?.classList.remove('show-transcript');
}
function openTranscript() {
  let panel = $('transcript-dialog');
  const art = document.querySelector('.art-side');
  if(!panel || !art) return;
  if(window.matchMedia('(max-width:720px)').matches) {
    if(panel.tagName !== 'DIALOG') {
      const dialog=document.createElement('dialog');dialog.id=panel.id;dialog.setAttribute('aria-label','Transcript');
      dialog.append(...panel.childNodes);panel.replaceWith(dialog);document.body.append(dialog);panel=dialog;
    }
    panel.hidden=false;if(!panel.open)panel.showModal();
    loadTranscript().then(()=>{updateTranscriptPosition(audio.currentTime);if(activeTranscriptRow)centreTranscriptRow(activeTranscriptRow.row);}).catch(()=>{});
    return;
  }
  if(panel.tagName === 'DIALOG') {
    const inline = document.createElement('section');
    inline.id = panel.id; inline.className = 'inline-transcript'; inline.setAttribute('aria-label','Transcript');
    inline.append(...panel.childNodes); panel.replaceWith(inline); art.append(inline); panel = inline;
  }
  panel.hidden = false;
  art.classList.add('show-transcript'); document.querySelector('.player-shell').classList.add('show-transcript');
  loadTranscript().then(() => {
    updateTranscriptPosition(audio.currentTime);
    if(activeTranscriptRow) centreTranscriptRow(activeTranscriptRow.row);
  }).catch(() => {});
}
$('open-transcript')?.addEventListener('click', openTranscript);
$('close-transcript')?.addEventListener('click', closeTranscript);

async function startEpisode() {
try {
  request = parseLink(page.search, mode);
  $('format').textContent = mode === 'clip' ? 'SHARED CLIP' : 'FULL EPISODE';
  if (request.comment) {
    $('quote').textContent = request.comment;
    $('quote').style.setProperty('--quote-size', `${Math.max(18, 37 - [...request.comment].length * .065)}px`);
    $('quote-section').hidden = false;
  }
  if (request.highlight) {
    $('highlight').textContent = request.highlight;
    $('highlight-section').hidden = false;
  }
  if (request.feed) showLink('feed', request.feed);
  if (mode === 'clip') {
    const whole = new URL('../p/', location.href);
    if (request.demo) whole.search = '?demo=1';
    else { whole.search = page.search; for (const k of ['s', 'e', 'c', 'h', 'n']) whole.searchParams.delete(k); }
    $('whole').href = whole.href; $('whole').hidden = false;
  }
  let metadata;
  if (request.demo) {
    document.querySelector('.demo-switch').hidden = false;
    document.querySelector(`.demo-switch a[href*="/${mode === 'clip' ? 'c' : 'p'}/"]`).setAttribute('aria-current', 'page');
    metadata = { title: 'A little room to listen.', podcast: 'Woopod / Player preview',
      summary: 'Original sound sample · no spoken recording', audio: new URL('./preview.mp3', import.meta.url).href };
  } else if (request.audio) {
    metadata = { title: request.title, podcast: request.podcast, audio: request.audio, summary: 'Shared audio · press play to begin' };
  } else {
    status('Finding this episode in its podcast feed…');
    const response = await fetch(new URL(`../api/v1/clip?${request.query}`, location.href), {
      signal: AbortSignal.timeout(22000), headers: { Accept: 'application/json' }, referrerPolicy: 'no-referrer'
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(resolverError(body));
    }
    metadata = await response.json();
    publicUrl(metadata.audio); // A resolver response never grants permission to load a non-HTTPS URL.
    if (!metadata.title || !metadata.podcast) throw new Error('The resolver returned incomplete episode information.');
  }
  $('episode-title').textContent = metadata.title;
  $('podcast-name').textContent = metadata.podcast;
  // Cached share HTML can predate the current script. Upgrade the optional
  // heading in place instead of aborting audio initialization on a missing node.
  let chapterTitle = $('chapter-title');
  if(!chapterTitle && request.chapterTitle) {
    const title = $('episode-title');
    const heading = document.createElement('div'); heading.className = 'episode-heading';
    title.replaceWith(heading); heading.append(title);
    chapterTitle = document.createElement('p'); chapterTitle.id = 'chapter-title'; chapterTitle.className = 'chapter-title';
    heading.append(chapterTitle);
  }
  if(chapterTitle) {
    chapterTitle.hidden = !request.chapterTitle;
    chapterTitle.textContent = request.chapterTitle ? `Chapter: ${request.chapterTitle}` : '';
  }
  $('episode-meta').textContent = [metadata.episodeNumber ? `Episode ${metadata.episodeNumber}` : '', metadata.date || ''].filter(Boolean).join(' · ');
  mountDescription($('open-description'), metadata.title, metadata.descriptionHtml || metadata.summary);
  document.title = `${metadata.title} · woopod`;
  if (metadata.artwork) {
    try { $('cover').src = publicUrl(metadata.artwork); $('cover').referrerPolicy = 'no-referrer'; $('cover').hidden = false; $('cover').onerror = () => { $('cover').hidden = true; }; } catch { /* Keep branded fallback. */ }
  }
  if (!request.demo) {
    showLink('publisher', metadata.audio);
    const item = { url: location.href, title: metadata.title, podcast: metadata.podcast, mode, artwork: metadata.artwork || '', feed: request.feed || '' };
    addHistory(item);
    setupLikeButton(item);
  }
  if(metadata.hasChapters && $('open-chapters')) {
    $('open-chapters').hidden = false;
    mountChapters($('open-chapters'), request, position => { if(controller) { if(controller.seekSource) controller.seekSource(position); else audio.currentTime = Math.min(controller.end, Math.max(controller.start, position)); } });
  }
  if (metadata.hasTranscript && $('open-transcript')) {
    $('open-transcript').hidden = false;
    if (request.highlight) queueMicrotask(openTranscript);
  }
  status('Loading the episode length…');
  durationTimer = setTimeout(() => { if(!initialized) { status('Audio is taking longer than usual. Tap Play to start loading, or try again.'); retry.hidden=false; } }, 22000);
  const initialize = () => {
    if (initialized || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    clearTimeout(durationTimer);
    try {
      const selected = bounds(request, audio.duration);
      initialized = true;
      const options = {clip: mode === 'clip', update: renderPosition, failure: m => status(m, true)};
      if(request.ranges) {
        request.ranges.forEach(r => bounds({...request, start:r.start, end:r.end}, audio.duration));
        controller = new StitchedPlayback(audio, request.ranges, options);
      } else controller = new BoundedPlayback(audio, selected, options);
      audio.currentTime = request.ranges?.[0].start ?? selected.start;
      $('seek').min = String(controller.start); $('seek').max = String(controller.end);
      $('range-label').textContent = mode === 'clip' ? request.ranges ? `${request.ranges.length} segments · ${timecode(controller.end)}` : `${timecode(selected.start)} — ${timecode(selected.end)}` : timecode(selected.end);
      for (const id of ['play', 'restart', 'back', 'forward', 'seek']) $(id).disabled = false;
      status(request.demo ? 'Original sound sample.' : 'Ready when you are.');
      renderPosition();
    } catch (e) { showError(e.message); }
  };
  audio.addEventListener('loadedmetadata', initialize);
  audio.addEventListener('durationchange', () => {
    initialize();
    if (controller && Number.isFinite(audio.duration) && !request.ranges && controller.end > audio.duration + .001) showError('The episode length changed; this selection no longer fits.');
  });
  audio.addEventListener('playing', () => status('Listening.'));
  audio.addEventListener('play', () => status('Starting audio…'));
  audio.addEventListener('waiting', () => { if (initialized && !audio.paused) status('Buffering…'); });
  audio.addEventListener('pause', () => { if (controller) status((controller.position ?? audio.currentTime) >= controller.end ? 'A good place to pause. Replay whenever you like.' : 'Paused. Take your time.'); });
  audio.addEventListener('error', () => showError('This audio could not load. The publisher may be unavailable or this browser may not support the recording.'));
  audio.src = metadata.audio;
  $('play').disabled = false;
  controlLabel('play', 'Play');
  audio.load();
  mountConversation({request, metadata, shareUrl: () => {
    // the canonical host, not whichever one this tab happens to be on: a shared link must point at the
    // origin that keeps the listener's history and favourites
    const shared = new URL(location.href); shared.protocol = 'https:'; shared.host = 'play.woopod.com'; shared.pathname = mode === 'clip' ? '/c' : '/p';
    if(!page.search) shared.search = '?demo=1';
    return shared.href;
  }, onClipRoot: root => {
    const updated = new URL(location.href); updated.searchParams.set('n', root);
    if(new TextEncoder().encode(updated.search.slice(1)).length > 2048) { status('Your public clip was posted, but this note makes the conversation link too long. Shorten the note before sharing.', true); return; }
    history.replaceState(null, '', updated); request.clipRoot = root;
  }});
  $('open-conversation').disabled = false;
} catch (e) {
  showError(e.name === 'TimeoutError' ? 'Finding this episode timed out. Try the original feed below.' : e.message);
}
}

/**
 * A live radio stream, which is an episode player with the length taken out.
 *
 * `initialize()` above waits for a finite `audio.duration` before it enables anything, and a live stream
 * reports `Infinity` — so the episode path would sit on "Loading the episode length…" and then declare a
 * failure. Radio therefore never waits for a length: play is live from the first frame, and the controls
 * that only make sense inside a recording (seek, timeline, restart, ±15/30, speed, "whole episode") are
 * removed rather than disabled, because a disabled button still reads as an error.
 */
function startRadio() {
  try {
    request = parseLink(page.search, mode);
  } catch (e) {
    showError(e.message);
    return;
  }
  $('format').textContent = 'LIVE RADIO';
  $('range-label').textContent = 'LIVE';
  $('episode-title').textContent = request.title;
  $('podcast-name').textContent = 'Radio';
  $('episode-meta').textContent = 'Live stream · press play to listen';
  document.title = `${request.title} · woopod`;
  showLink('publisher', request.homepage, radioUrl);
  const item = { url: location.href, title: request.title, podcast: 'Radio', mode, homepage: request.homepage || '' };
  addHistory(item);
  setupLikeButton(item);
  // the episode controls have no meaning on a stream that is being broadcast right now
  for (const id of ['restart', 'back', 'forward', 'seek']) $(id).hidden = true;
  $('timeline').hidden = true;
  $('current').hidden = true;
  $('remaining').hidden = true;
  $('whole').hidden = true;
  $('open-conversation').hidden = true;
  if($('open-transcript')) $('open-transcript').hidden = true;
  document.querySelector('.speed-control').hidden = true;
  document.querySelector('.times').hidden = true;
  $('play').disabled = false;
  status('Press play to listen live.');
  audio.preload = 'none';
  audio.src = request.audio;
  audio.addEventListener('playing', () => { status('Listening live.'); renderRadio(); });
  audio.addEventListener('pause', () => status('Paused. The station plays live, so you rejoin where it is now.'));
  audio.addEventListener('waiting', () => { if (!audio.paused) status('Buffering…'); });
  audio.addEventListener('error', () => showError('This stream could not load. The station may be offline, or this browser may not support its format.'));
  renderRadio();
}
function renderRadio() {
  icon('play', audio.paused ? 'play' : 'pause');
  controlLabel('play', audio.paused ? 'Play' : 'Pause');
}

if (mode === 'radio') startRadio(); else startEpisode();

$('play').addEventListener('click', () => {
  // radio has no BoundedPlayback to lean on: the stream is played and paused directly
  if (controller) audio.paused ? controller.play() : audio.pause();
  else if (mode !== 'radio' && audio.src) { audio.play().catch(() => { status('Tap Play again to start audio, or try the publisher audio link.', true); loadingIndicator.hidden=true; }); }
  else if (mode === 'radio') { if (audio.paused) audio.play().then(renderRadio).catch(() => status('The browser refused to start the stream. Press play again, or open the stream directly.', true)); else { audio.pause(); renderRadio(); } }
});
$('restart').addEventListener('click', () => { if (controller) { controller.seek(controller.start); controller.play(); } });
$('back').addEventListener('click', () => controller?.seek((controller.position ?? audio.currentTime) - 15));
$('forward').addEventListener('click', () => controller?.seek((controller.position ?? audio.currentTime) + 30));
$('seek').addEventListener('input', () => controller?.seek(Number($('seek').value)));
$('speed').addEventListener('input', () => { audio.playbackRate = Number($('speed').value); $('speed-value').textContent = `${Number($('speed').value)}×`; });
document.addEventListener('click', e => { const settings = document.querySelector('.settings'); if (settings && !settings.contains(e.target)) settings.open = false; });
window.addEventListener('pagehide', () => { controller?.dispose(); clearTimeout(durationTimer); disposeAudioLoading(); });
mountLibraryModal();

// Fit episode titles; long notes scroll independently at a readable font size.
function fitCopy() {
  document.querySelector('.player-shell').classList.remove('compact-copy');
  $('episode-title').style.fontSize='';
  const quote=$('quote');
  if(quote.scrollHeight>quote.clientHeight+1)quote.tabIndex=0;else quote.removeAttribute('tabindex');
}

let fitFrame;
const scheduleFit = () => { cancelAnimationFrame(fitFrame); fitFrame = requestAnimationFrame(fitCopy); };
const layoutObserver = new ResizeObserver(scheduleFit);
layoutObserver.observe(document.querySelector('main'));
layoutObserver.observe($('quote')); 
new MutationObserver(scheduleFit).observe(document.querySelector('.episode-heading'), {childList:true,subtree:true,characterData:true});
document.fonts?.ready.then(scheduleFit);
window.addEventListener('resize',scheduleFit);
scheduleFit();

// Close the options popover as its action opens a dialog (native Escape/outside dismissal remains available).
document.querySelector('.settings-panel')?.addEventListener('click', event => {
  if(event.target.closest('button:not(:disabled)')) document.querySelector('.settings').open = false;
});
document.querySelector('.settings')?.addEventListener('keydown', event => {
  if(event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary').focus(); }
});

if(mode==='clip') import('./clip-sharer.mjs').then(({mountClipSharer})=>mountClipSharer(page.search)).catch(()=>{});
