import {savedPasskey,protectAccount,unlockAccount,forgetPasskey} from './passkeys.mjs';
import {SIGNER_RELAYS,connectionError} from './account-connection.mjs';
import {profileContent} from './profile.mjs';
import {relayPublish,RELAYS} from './social.mjs';
import {generateSecretKey,getPublicKey,finalizeEvent} from 'nostr-tools/pure';
import {decode,nsecEncode,npubEncode} from 'nostr-tools/nip19';
import {BunkerSigner,parseBunkerInput,createNostrConnectURI} from 'nostr-tools/nip46';
import QRCode from 'qrcode';
let signer=null, publicKey=null;
export const accountKey=()=>publicKey;
export const accountDetails=()=>signer?.profile;
export async function accountSigner(){if(!signer) await connectAccount(); if(!signer) throw Error('Sign in to comment.'); return signer;}
export function signOut(){Promise.resolve(signer?.close?.()).catch(()=>{}); signer=null;publicKey=null;window.dispatchEvent(new Event('woopod-account'));}
function askSigner(type,payload=''){
 return new Promise((resolve,reject)=>{
  const dialog=document.createElement('dialog');dialog.className='description-dialog account-dialog';
  dialog.innerHTML='<h2>Approve in your signer</h2><p>Open Amber or your signer, approve, then return and paste the copied result.</p><a class="account-link">Open signer</a><textarea aria-label="Signer result" placeholder="Paste signer result"></textarea><button type="button">Continue</button><button type="button">Cancel</button>';
  const link=dialog.querySelector('a');link.href=`nostrsigner:${encodeURIComponent(payload)}?type=${type}&returnType=event&compressionType=none${publicKey?'&current_user='+publicKey:''}`;
  const buttons=dialog.querySelectorAll('button');buttons[0].onclick=()=>{const text=dialog.querySelector('textarea').value.trim();if(!text)return;resolve(text);dialog.close();};buttons[1].onclick=()=>dialog.close();
  dialog.onclose=()=>{reject(Error('Signer request cancelled.'));dialog.remove();};document.body.append(dialog);dialog.showModal();
 });
}
export function connectAccount(){
 return new Promise((resolve,reject)=>{
 const dialog=document.createElement('dialog');dialog.className='description-dialog account-dialog';
 dialog.innerHTML=`<div class="description-heading"><h2>Sign in to comment</h2><button aria-label="Close">×</button></div><p>Read freely. Use one account across compatible apps.</p><div class="account-options"></div><p class="account-status" role="status"></p><div class="account-extra"></div>`;
 const extra=dialog.querySelector('.account-extra'),status=dialog.querySelector('.account-status');let connected=false,pending=null;let camera=null;const abort=new AbortController();
 const done=async s=>{status.textContent='Signer connected. Confirming your account…';let timer;let key;try{key=await Promise.race([s.getPublicKey(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('The signer has not returned your account identity. Approve get_public_key in your signer, then reconnect.')),30000);})]);}catch(error){await s.close?.();throw error;}finally{clearTimeout(timer);}if(!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid public key.');if(!dialog.open){s.close?.();return;}signer=s;publicKey=key;connected=true;window.dispatchEvent(new Event('woopod-account'));dialog.close();resolve(s);};
 const signerOptions={onauth:url=>{const link=document.createElement('a');let parsed;try{parsed=new URL(url);if(parsed.protocol!=='https:')throw Error();}catch{status.textContent='The signer returned an invalid approval link.';return;}link.href=parsed.href;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Approve connection in your signer';link.className='account-link';extra.append(link);status.textContent='Your signer needs another approval. Open the link below, then return here.';}};
 const action=(name,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=name;dialog.querySelector('.account-options').append(b);b.onclick=async()=>{if(pending)return;extra.replaceChildren();status.textContent='';try{await fn();}catch(e){status.textContent=connectionError(e);}};};
 const local=key=>({getPublicKey:async()=>getPublicKey(key),signEvent:async event=>finalizeEvent(event,key),close:()=>key.fill(0)});
 const input=(placeholder,password=false)=>{const field=document.createElement('input');field.type=password?'password':'text';field.placeholder=placeholder;field.setAttribute('aria-label',placeholder);field.autocomplete='off';extra.append(field);return field;};
 const next=(label,fn)=>{const b=document.createElement('button');b.textContent=label;b.onclick=async()=>{try{await fn();}catch(e){status.textContent=e.message;}};extra.append(b);};
 if(savedPasskey()) {
 action('Sign in with passkey',async()=>{status.textContent='Unlock your saved profile with your passkey…';const {secret,pubkey}=await unlockAccount();if(getPublicKey(secret)!==pubkey){secret.fill(0);throw Error('Saved account identity does not match.');}await done(local(secret));});
 action('Forget saved passkey account',async()=>{if(confirm('Remove the encrypted account from this browser? Keep your private key safe so you can sign in again.')){forgetPasskey();signOut();status.textContent='Saved account removed from this browser. The passkey itself can be removed in your password manager.';}});
 }
 const rememberOption=()=>{const label=document.createElement('label');label.className='remember-account';const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=!savedPasskey();checkbox.disabled=!!savedPasskey();label.append(checkbox,' Protect and remember this profile with a passkey');extra.append(label);const hint=document.createElement('p');hint.textContent='Saved encrypted in this browser. Unlock on future visits. Keep your secret key as recovery; clearing site data removes the saved copy.';extra.append(hint);return checkbox;};
 action('Browser extension',async()=>{if(!window.nostr?.signEvent)throw Error('No browser signer detected. Try QR or Amber.');await done(window.nostr);});
 action('Amber / Android signer',async()=>{const raw=await askSigner('get_public_key');let key=raw;try{const data=JSON.parse(raw);key=data.pubkey||data.result;}catch{}if(key.startsWith('npub'))key=decode(key).data; await done({getPublicKey:async()=>key,signEvent:async event=>JSON.parse(await askSigner('sign_event',JSON.stringify(event)))});});
 action('Connect with QR code',async()=>{
  const key=generateSecretKey(),secret=crypto.randomUUID();const uri=createNostrConnectURI({clientPubkey:getPublicKey(key),secret,relays:SIGNER_RELAYS,name:'Woopod',url:location.origin,perms:['get_public_key','sign_event:1']});
  const waiting=BunkerSigner.fromURI(key,uri,signerOptions,AbortSignal.any([abort.signal,AbortSignal.timeout(120000)]));
  waiting.catch(()=>{});
  const canvas=document.createElement('canvas');extra.append(canvas);await QRCode.toCanvas(canvas,uri,{width:240,margin:2});
  const copy=document.createElement('button');copy.textContent='Copy connection link';copy.onclick=()=>navigator.clipboard.writeText(uri);extra.append(copy);
  status.textContent='Scan with your remote signer. Waiting for approval…';pending=true;
  try{const s=await waiting;status.textContent='Approval received. Confirming your account…';await done(s);}finally{pending=false;if(!connected)key.fill(0);}
 });
 action('Paste bunker connection',async()=>{const field=input('bunker:// connection');next('Connect',async()=>{const bp=await parseBunkerInput(field.value.trim());if(!bp)throw Error('Invalid connection.');const s=BunkerSigner.fromBunker(generateSecretKey(),bp,signerOptions);await s.connect();await done(s);});});
 action('Scan connection QR',async()=>{
  if(!window.BarcodeDetector)throw Error('QR scanning is not available in this browser. Paste the bunker connection instead.');
  camera=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});
  const video=document.createElement('video');video.playsInline=true;video.srcObject=camera;video.style.width='100%';extra.append(video);await video.play();
  const detector=new BarcodeDetector({formats:['qr_code']});pending=true;
  try{while(dialog.open){const codes=await detector.detect(video);const value=codes.find(x=>x.rawValue.startsWith('bunker://'));if(value){const bp=await parseBunkerInput(value.rawValue);if(!bp)throw Error('Invalid connection.');const s=BunkerSigner.fromBunker(generateSecretKey(),bp,signerOptions);await s.connect();await done(s);break;}await new Promise(r=>setTimeout(r,200));}}
  finally{pending=false;camera?.getTracks().forEach(t=>t.stop());camera=null;}
 });
 action('Private key',async()=>{status.textContent='Sign in with your secret key. You can protect a saved copy using a passkey.';const field=input('nsec…',true);const remember=rememberOption();next('Sign in',async()=>{const value=decode(field.value.trim());if(value.type!=='nsec')throw Error('Enter an nsec private key.');if(remember.checked)await protectAccount(value.data,getPublicKey(value.data));field.value='';await done(local(value.data));});});
 action('Create account',async()=>{
  const key=generateSecretKey();const seed=crypto.randomUUID();const avatar=document.createElement('img');avatar.src=profileContent('Preview',seed).picture;avatar.alt='Your generated profile picture';avatar.width=80;avatar.height=80;avatar.referrerPolicy='no-referrer';extra.append(avatar);const field=input('Your name');field.maxLength=50;const warning=document.createElement('p');warning.textContent='Save your secret key safely. A passkey can protect a saved copy in this browser. Losing the key means losing access to this particular profile and its identity. You can still create a new profile.';extra.append(warning);
  const secret=document.createElement('input');secret.type='password';secret.readOnly=true;secret.value=nsecEncode(key);secret.setAttribute('aria-label','Secret account key');extra.append(secret);
  const remember=rememberOption();
  next('Show / hide secret',()=>{secret.type=secret.type==='password'?'text':'password';});next('Copy secret',()=>navigator.clipboard.writeText(secret.value));
  next('I saved my key — create profile',async()=>{
    const profile=profileContent(field.value,seed);const name=profile.name;
    if(remember.checked && !savedPasskey()){status.textContent='Create a passkey to protect this profile…';await protectAccount(key,getPublicKey(key));}
    const event={pubkey:getPublicKey(key),created_at:Math.floor(Date.now()/1000),kind:0,tags:[],content:JSON.stringify(profile)};
    const response=await fetch('/api/v1/admission',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(event),signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('Account publishing is temporarily unavailable. Keep your saved key and try again.');
    const data=await response.json();if(data.tag?.[0]!=='woopod'||!/^[a-f0-9]{128}$/.test(data.tag[1]))throw Error('Could not authorize profile.');
    event.tags.push(data.tag);const signed=finalizeEvent(event,key);
    await relayPublish('wss://nostr.woopod.com',signed);
    const publications=await Promise.allSettled([...RELAYS.filter(x=>x!=='wss://nostr.woopod.com'),'wss://purplepag.es'].map(relay=>relayPublish(relay,signed)));
    const s=local(key);s.displayName=name;s.profile={...profile,relayNotice:publications.at(-1)?.status==='fulfilled'?'':'Profile saved to Woopod. Publishing to purplepag.es was not confirmed.'};await done(s);
  });
 });
 dialog.querySelector('.description-heading button').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{abort.abort();camera?.getTracks().forEach(t=>t.stop());dialog.remove();if(!connected)reject(Error('Sign-in cancelled.'));},{once:true});document.body.append(dialog);dialog.showModal();
 });
}
