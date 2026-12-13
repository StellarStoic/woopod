export function clipSharer(search) {
  const q=new URLSearchParams(search);
  if(q.getAll('by').length!==1 || q.getAll('ln').length!==1)return null;
  const name=q.get('by').trim(), address=q.get('ln').trim().toLowerCase();
  if(!name || [...name].length>100 || /[\u0000-\u001f\u007f]/.test(name))return null;
  if(!/^[a-z0-9._+\-]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/.test(address) || address.length>320)return null;
  const host=address.split('@')[1];
  if(/\.(onion|local|localhost|internal|invalid|test)$/.test(host) || host.split('.').some(p=>!p || p.startsWith('-') || p.endsWith('-')))return null;
  return {name,address};
}
export function mountClipSharer(search,container=document.querySelector('main')) {
  const sharer=clipSharer(search);if(!sharer || !container)return;
  const section=document.createElement('section');section.className='clip-sharer';
  const attribution=document.createElement('p');attribution.textContent=`This clip has been clipped by ${sharer.name}`;
  const boost=document.createElement('button');boost.type='button';boost.textContent='Boost';
  const dialog=document.createElement('dialog');dialog.className='clip-support-dialog';
  const close=document.createElement('button');close.type='button';close.className='clip-support-close';close.textContent='×';close.setAttribute('aria-label','Close');close.onclick=()=>dialog.close();
  const title=document.createElement('h2');title.textContent=`Support ${sharer.name}`;
  const explain=document.createElement('p');explain.textContent='Recipient supplied by this clip link. Check the address before sending. Your wallet will let you choose an amount and confirm.';
  const address=document.createElement('p');address.className='clip-support-address';address.textContent=sharer.address;
  const open=document.createElement('a');open.href=`lightning:${sharer.address}`;open.textContent='Open Lightning wallet';open.className='clip-support-open';
  const copy=document.createElement('button');copy.type='button';copy.textContent='Copy address';
  const status=document.createElement('p');status.setAttribute('role','status');
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(sharer.address);status.textContent='Address copied.';}catch{status.textContent='Select and copy the address above.';}};
  dialog.append(close,title,explain,address,open,copy,status);document.body.append(dialog);
  boost.onclick=()=>dialog.showModal();dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
  section.append(attribution,boost);const anchor=container.querySelector('.under-player');if(anchor)anchor.before(section);else container.append(section);
}
