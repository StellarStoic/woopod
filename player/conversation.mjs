import {cachedProfile,loadProfiles} from './profiles.mjs';
import {cleanComment,boostDisplay,receiptReferences} from './boosts.mjs';
import {accountSigner,connectAccount,signOut,accountKey,accountDetails} from './account.mjs';
import { RELAYS, verified, draft, sameUnsigned, values, thread, readDiscussion, relayPublish, relayRead } from './social.mjs';

export function mountConversation({ request, metadata, shareUrl, onClipRoot }) {
  const dialog=document.querySelector('#conversation'), list=document.querySelector('#comments'), status=document.querySelector('#social-status');
  const compose=document.querySelector('#comment-text'), send=document.querySelector('#comment-send'), retry=document.querySelector('#comment-retry'), older=document.querySelector('#comments-older');
  // Upgrade cached pages that still contain the former scope dropdown.
  const oldScope=document.querySelector('#comment-scope');
  if(oldScope){document.querySelector('label[for="comment-scope"]')?.remove();oldScope.remove();}
  const scopeName=request.mode==='show'?'podcast':request.mode==='clip'?'clip':'episode';
  document.querySelector('#conversation-title').textContent=scopeName==='podcast'?'Podcast comments':scopeName==='clip'?'Clip comments':'Episode comments';
  const feedId=metadata.podcastGuid?`podcast:guid:${metadata.podcastGuid}`:'';
  const episodeId=metadata.episodeGuidSource==='eg'&&metadata.episodeGuid?`podcast:item:guid:${metadata.episodeGuid}`:metadata.audio;
  const episodeScope={id:episodeId,kind:episodeId?.startsWith('podcast:item:guid:')?'podcast:item:guid':'web',title:metadata.title,link:metadata.audio,feedId};
  const podcastScope={id:feedId||request.feed,kind:feedId?'podcast:guid':'web',title:metadata.podcast,link:request.feed||metadata.feed,feedId};
  const scopes={episode:episodeScope,podcast:podcastScope,clip:{...episodeScope,link:shareUrl(),clipRoot:request.clipRoot||null}};
  const accountBar=document.createElement('div');accountBar.className='account-bar';
  const login=document.createElement('button');login.type='button';const logout=document.createElement('button');logout.type='button';logout.textContent='Sign out';accountBar.append(login,logout);document.querySelector('#comment-form').before(accountBar);
  let shownAccountNotice=null;
  function updateAccount(){const key=accountKey();login.textContent=key?'Connected · '+(accountDetails()?.name||cachedProfile(key)?.name||cachedProfile(key)?.nip05||key.slice(0,8)+'…'):'Sign in to comment';if(accountDetails()?.relayNotice && shownAccountNotice!==accountDetails().relayNotice){shownAccountNotice=accountDetails().relayNotice;status.textContent=shownAccountNotice;}logout.hidden=!key;document.querySelector('#comment-form').hidden=!key||!!request.demo;retry.hidden=!key||!pending||pending.event.pubkey!==key;}
  login.onclick=()=>connectAccount().catch(e=>{status.textContent=e.message;});logout.onclick=signOut;window.addEventListener('woopod-account',()=>{updateAccount();render();});
  let scope=scopes[scopeName], events=[], cursors={}, controller=null, parent=null, key=null, pending=null, busy=false;
  updateAccount();
  let muted=[];try{muted=JSON.parse(localStorage.getItem('woopod-social-muted')||'[]');}catch{}
  const label=pubkey=>`${pubkey.slice(0,10)}…${pubkey.slice(-5)}`;
  const note=(text)=>{status.textContent=text;};
  const unmute=document.querySelector('#comments-unmute');
  unmute.addEventListener('click',()=>{muted=[];try{localStorage.removeItem('woopod-social-muted');}catch{}render();});
  const button=(text,action)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.addEventListener('click',action);return b;};
  const scopeKey=()=>scope.clipRoot||scope.link;
  function remember(){if(pending)try{localStorage.setItem(`woopod-social-outbox:${scopeKey()}`,JSON.stringify(pending));}catch{throw Error('The browser could not save this post for a safe retry. Nothing was sent.');}}
  function restore(){pending=null;try{const saved=JSON.parse(localStorage.getItem(`woopod-social-outbox:${scopeKey()}`));if(saved&&verified(saved.event))pending=saved;}catch{}retry.hidden=!accountKey()||!pending||pending.event.pubkey!==accountKey();}
  function applyProfile(node){
    const key=node.dataset.pubkey;const profile=cachedProfile(key);
    node.textContent=profile?.name||profile?.nip05||label(key);
    node.title=profile?.nip05?profile.nip05+' (profile claim)':key;
    const image=node.previousElementSibling;
    if(profile?.picture){image.src=profile.picture;image.hidden=false;image.onerror=()=>{image.hidden=true;};}
  }
  function render(){
    unmute.hidden=!muted.length;list.replaceChildren();const rows=thread(scope,events,muted);
    if(!rows.length){const empty=document.createElement('p');empty.textContent='No public comments loaded yet.';list.append(empty);}
    for(const event of rows){const item=document.createElement('article');item.className='public-comment';
      const author=document.createElement('strong');
      const avatar=document.createElement('img');avatar.className='comment-avatar';avatar.alt='';avatar.loading='lazy';avatar.referrerPolicy='no-referrer';avatar.hidden=true;
      const name=document.createElement('span');name.className='comment-author-name';name.dataset.pubkey=event.pubkey;
      author.append(avatar,name);applyProfile(name);

      const time=document.createElement('time');time.dateTime=new Date(event.created_at*1000).toISOString();time.textContent=new Date(event.created_at*1000).toLocaleString();
      const body=document.createElement('p');body.textContent=cleanComment(event,metadata.audio,events);
      const boost=boostDisplay(event,events);
      if(boost){const badge=document.createElement('span');badge.className='boost-amount';badge.textContent='⚡ '+boost.sats+' sats';badge.title=boost.label+' · relay data is not independent proof of settlement';author.append(' ',badge);}
      item.append(author,time,body);
      if(event.kind===1 && accountKey())item.append(button('Reply',()=>{parent=event;document.querySelector('#reply-target').textContent=`Replying to ${label(event.pubkey)}`;compose.focus();compose.scrollIntoView({block:'nearest',behavior:'smooth'});}));
      if(event.pubkey!==accountKey())item.append(button('Mute author',()=>{muted=[...new Set([...muted,event.pubkey])];try{localStorage.setItem('woopod-social-muted',JSON.stringify(muted));}catch{}render();}));
      list.append(item);
    }
    loadProfiles(rows.map(e=>e.pubkey)).then(()=>{list.querySelectorAll('.comment-author-name').forEach(applyProfile);updateAccount();}).catch(()=>{});
    updateAccount();
    compose.disabled=busy;
    send.disabled=busy||request.demo;send.textContent=busy?'Waiting for confirmation…':scopeName==='clip'&&!scope.clipRoot?'Post clip publicly':'Post publicly';
  }
  async function loadBoosts(active,signal){
    const posts=thread(active,events,muted);const ids=posts.slice(-100).map(e=>e.id);
    const refs=[...new Set(posts.flatMap(e=>receiptReferences(e.content).map(r=>r.id)))].slice(0,100);
    const reads=RELAYS.flatMap(relay=>[...(ids.length?[{kinds:[9735],'#e':ids,limit:300}]:[]),...(refs.length?[{kinds:[9735],ids:refs,limit:100}]:[])].map(filter=>relayRead(relay,filter,signal)));
    const results=await Promise.allSettled(reads);if(signal.aborted||active!==scope)return;
    const receipts=results.flatMap(r=>r.status==='fulfilled'?r.value:[]).filter(e=>e.kind===9735&&verified(e));
    events=[...new Map([...events,...receipts].map(e=>[e.id,e])).values()];render();
  }
  async function load(append=false){
    controller?.abort();
    if(scopeName==='clip'&&!scope.clipRoot){events=[];render();note('Post this clip publicly to start its own conversation.');return;}
    controller=new AbortController();const active=scope;note('Loading public comments…');
    try{const result=await readDiscussion(active,{previous:append?events:[],cursors:append?cursors:{},signal:controller.signal});if(active!==scope)return;events=result.events;cursors=result.cursors;older.hidden=!result.more;render();note(result.warnings.length?[...new Set(result.warnings)].join(' '):'Public conversation · Fountain and compatible apps.');loadBoosts(active,controller.signal).catch(()=>{});}
    catch(e){if(e.name!=='AbortError')note('Comments could not load. Refresh to try again.');}
  }
  async function publish(){
    if(!pending)return;busy=true;render();
    try{
      remember();const accepted=new Set(pending.accepted||[]);
      if(!pending.event.tags.some(t=>t[0]==='woopod'))throw Error('This saved post lacks Woopod authorization. Create a new comment instead.');
      const destinations=RELAYS;
      const result=await Promise.allSettled(destinations.filter(r=>!accepted.has(r)).map(r=>relayPublish(r,pending.event)));
      result.forEach(r=>{if(r.status==='fulfilled')accepted.add(r.value);});pending.accepted=[...accepted];remember();
      if(accepted.size){compose.value='';parent=null;document.querySelector('#reply-target').textContent='';events=[...new Map([...events,pending.event].map(e=>[e.id,e])).values()];
        if(scopeName==='clip'&&!scope.clipRoot){const oldKey=scopeKey();scope.clipRoot=pending.event.id;onClipRoot?.(scope.clipRoot);remember();try{localStorage.removeItem(`woopod-social-outbox:${oldKey}`);}catch{}}
      }
      note(accepted.size?`Accepted by ${[...accepted].map(r=>new URL(r).hostname).join(', ')}. ${accepted.has(RELAYS[0])?"Fountain’s indexing may take time.":'Fountain is still unconfirmed. Retry uses the same post.'}${!destinations.includes(RELAYS[2])?' Woopod storage is not configured on this website.':''}`:'No relay confirmed publication. Retry sends the same signed post.');
      updateAccount();
    }catch(e){note(e.message);}finally{busy=false;render();}
  }
  document.querySelector('#open-conversation').addEventListener('click',()=>{dialog.showModal();restore();render();if(request.demo)note('Sound preview. Open a real episode share link to read or post comments.');else load();});
  document.querySelector('#close-conversation').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
  dialog.addEventListener('close',()=>controller?.abort());
  document.querySelector('#comments-refresh').addEventListener('click',()=>{if(!request.demo)load();});
  older.addEventListener('click',()=>load(true));
  document.querySelector('#cancel-reply').addEventListener('click',()=>{parent=null;document.querySelector('#reply-target').textContent='';});
  retry.addEventListener('click',async()=>{try{const signer=await accountSigner();key=await signer.getPublicKey();if(key!==pending?.event.pubkey)throw Error('Reconnect the account that signed this post.');await publish();}catch(e){note(e.message);}});
  document.querySelector('#comment-form').addEventListener('submit',async e=>{
    e.preventDefault();if(busy||request.demo||!accountKey())return;
    busy=true;render();
    try{
      const signer=await accountSigner();
      key=await signer.getPublicKey();
      const reply=parent||(scope.clipRoot?thread(scope,events).find(e=>e.id===scope.clipRoot):null);
      const unsigned=draft(scope,key,compose.value,reply);
      const response=await fetch(new URL('../api/v1/admission',location.href),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pubkey:key,created_at:unsigned.created_at,kind:unsigned.kind,tags:unsigned.tags,content:unsigned.content}),signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error('Posting is temporarily unavailable. Your comment has not been sent.');
      const admission=await response.json();
      if(!Array.isArray(admission.tag)||admission.tag[0]!=='woopod'||!/^[0-9a-f]{128}$/.test(admission.tag[1]))throw Error('Could not prepare your comment. Nothing was sent.');
      unsigned.tags.push(admission.tag);
      const signed=await signer.signEvent(unsigned);
      if(!sameUnsigned(unsigned,signed)||!verified(signed))throw Error('The signer changed the message or returned an invalid signature. Nothing was sent.');
      pending={event:signed,accepted:[]};remember();await publish();
    }catch(e){note(e.message);}finally{busy=false;render();}
  });
  window.addEventListener('pagehide',()=>controller?.abort());
}
