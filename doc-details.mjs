/** Return the exact end of the preview, or null when the complete copy fits. */
export function previewEnd(text, limit = 69) {
  const words = [...text.matchAll(/\S+/gu)];
  return words.length > limit ? words[limit - 1].index + words[limit - 1][0].length : null;
}

/** Keep full, linked copy in the document and in search without clipping by visual height. */
export function setupDocDetails(items, doc = document) {
  const disclosures = new Map();
  const setExpanded = (item, expanded) => {
    const state = disclosures.get(item);
    if (!state) return;
    state.copy.hidden = !expanded;
    state.preview.hidden = expanded;
    item.classList.toggle('is-expanded', expanded);
    state.button.textContent = expanded ? 'Show less' : 'Show full details';
    state.button.setAttribute('aria-expanded', String(expanded));
  };
  items.forEach((item, index) => {
    const copy = item.querySelector('p');
    const end = copy && previewEnd(copy.textContent);
    if (end == null) return;
    const preview = doc.createElement('p');
    preview.className = 'doc-preview';
    const walker = doc.createTreeWalker(copy, 4 /* NodeFilter.SHOW_TEXT */);
    const range = doc.createRange();
    range.setStart(copy, 0);
    let remaining = end;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (remaining <= node.textContent.length) {
        range.setEnd(node, remaining);
        break;
      }
      remaining -= node.textContent.length;
    }
    preview.append(range.cloneContents(), doc.createTextNode('…'));
    copy.id ||= `homepage-doc-text-${index}`;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'doc-more';
    button.setAttribute('aria-controls', copy.id);
    button.addEventListener('click', () => setExpanded(item, copy.hidden));
    preview.addEventListener('click', (event) => {
      if (!event.target.closest('a')) setExpanded(item, true);
    });
    copy.before(preview);
    copy.after(button);
    item.classList.add('has-more');
    disclosures.set(item, { copy, preview, button });
    setExpanded(item, false);
  });
  return setExpanded;
}
