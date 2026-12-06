// Publisher copy is displayed as plain text, never executable markup.
export function mountDescription(button, title, description) {
  if (!button) return;
  const template = document.createElement('template');
  template.innerHTML = String(description || '');
  template.content.querySelectorAll('script,style,iframe,object,embed,svg,math,form,input,button').forEach(node => node.remove());
  const text = template.content.textContent.trim();
  const allowed=new Set(['P','BR','DIV','UL','OL','LI','STRONG','B','EM','I','BLOCKQUOTE','CODE','PRE','H1','H2','H3','H4','A','HR','TABLE','THEAD','TBODY','TR','TH','TD']);
  function safeNode(source){
    if(source.nodeType===3)return document.createTextNode(source.textContent);
    if(source.nodeType!==1)return document.createTextNode('');
    const node=allowed.has(source.tagName)?document.createElement(source.tagName.toLowerCase()):document.createElement('span');
    if(source.tagName==='A')try{const url=new URL(source.getAttribute('href'));if(['https:','http:','mailto:'].includes(url.protocol)&&!url.username&&!url.password){node.href=url.href;node.rel='noopener noreferrer';node.target='_blank';}}catch{}
    for(const child of source.childNodes)node.append(safeNode(child));
    return node;
  }
  button.hidden = !text;
  if (!text) return;
  button.onclick = () => {
    const dialog = document.createElement('dialog');
    dialog.className = 'description-dialog';
    dialog.setAttribute('aria-label', 'Description');
    const heading = document.createElement('div'); heading.className = 'description-heading';
    const name = document.createElement('h2'); name.textContent = title;
    const close = document.createElement('button'); close.type = 'button'; close.textContent = '×'; close.setAttribute('aria-label', 'Close description');
    const copy = document.createElement('div'); copy.className = 'description-copy'; for(const child of template.content.childNodes)copy.append(safeNode(child));
    heading.append(name, close); dialog.append(heading, copy); document.body.append(dialog);
    close.onclick = () => dialog.close();
    dialog.addEventListener('click', event => { if(event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { dialog.remove(); button.focus(); }, {once:true});
    dialog.showModal();
  };
}
