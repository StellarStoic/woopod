// Publisher copy is displayed as plain text, never executable markup.
export function mountDescription(button, title, description) {
  if (!button) return;
  const template = document.createElement('template');
  template.innerHTML = String(description || '');
  template.content.querySelectorAll('script,style').forEach(node => node.remove());
  template.content.querySelectorAll('br').forEach(node => node.replaceWith(document.createTextNode('\n')));
  template.content.querySelectorAll('p,div,li,h1,h2,h3,blockquote').forEach(node => node.append(document.createTextNode('\n\n')));
  const text = template.content.textContent.trim();
  button.hidden = !text;
  if (!text) return;
  button.onclick = () => {
    const dialog = document.createElement('dialog');
    dialog.className = 'description-dialog';
    dialog.setAttribute('aria-label', 'Description');
    const heading = document.createElement('div'); heading.className = 'description-heading';
    const name = document.createElement('h2'); name.textContent = title;
    const close = document.createElement('button'); close.type = 'button'; close.textContent = '×'; close.setAttribute('aria-label', 'Close description');
    const copy = document.createElement('div'); copy.className = 'description-copy'; copy.textContent = text;
    heading.append(name, close); dialog.append(heading, copy); document.body.append(dialog);
    close.onclick = () => dialog.close();
    dialog.addEventListener('click', event => { if(event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { dialog.remove(); button.focus(); }, {once:true});
    dialog.showModal();
  };
}
