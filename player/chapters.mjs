import {timecode, resolverError} from './core.mjs';
export function mountChapters(button, request, seek) {
  if(!button) return;
  button.onclick = async () => {
    const dialog = document.createElement('dialog'); dialog.className = 'description-dialog chapters-dialog'; dialog.setAttribute('aria-label', 'Chapters');
    const heading = document.createElement('div'); heading.className = 'description-heading';
    const title = document.createElement('h2'); title.textContent = 'Chapters';
    const close = document.createElement('button'); close.type = 'button'; close.textContent = '×'; close.setAttribute('aria-label', 'Close chapters');
    heading.append(title,close);
    const list = document.createElement('div'); list.className = 'chapter-list'; list.textContent = 'Loading chapters…'; list.setAttribute('role','status');
    dialog.append(heading,list); document.body.append(dialog); dialog.showModal();
    const abort = new AbortController();
    close.onclick = () => dialog.close();
    dialog.addEventListener('click', event => { if(event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { abort.abort(); dialog.remove(); button.focus(); }, {once:true});
    try {
      const response = await fetch(new URL(`../api/v1/chapters?${request.query}`, location.href), {signal: AbortSignal.any([abort.signal, AbortSignal.timeout(22000)]), referrerPolicy:'no-referrer'});
      const data = await response.json(); if(!response.ok) throw new Error(resolverError(data));
      list.replaceChildren();
      for(const chapter of data.chapters || []) {
        if(!Number.isFinite(chapter.start) || chapter.start < 0) continue;
        const row = document.createElement('button'); row.type = 'button'; row.className = 'chapter-row';
        const time = document.createElement('span'); time.textContent = timecode(chapter.start);
        const label = document.createElement('span'); label.textContent = chapter.title;
        row.append(time,label);
        row.disabled = request.mode === 'clip' && (chapter.start < request.start || chapter.start >= request.end);
        row.onclick = () => { seek(chapter.start); dialog.close(); };
        list.append(row);
      }
      if(!list.children.length) list.textContent = 'No chapters available.';
    } catch(error) { if(!abort.signal.aborted) list.textContent = error.message || 'Chapters could not be loaded.'; }
  };
}
