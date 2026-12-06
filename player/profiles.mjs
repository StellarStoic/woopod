import {verified,relayRead} from './social.mjs';
const cache=new Map();let loading=null;
export const cachedProfile=key=>cache.get(key)?.profile;
export function parseProfile(event){
 if(event?.kind!==0||!verified(event))return null;
 try{const data=JSON.parse(event.content);const clean=v=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,256):'';
 let picture='';try{const u=new URL(data.picture);if(u.protocol==='https:'&&!u.username&&!u.password)picture=u.href;}catch{}
 return {name:clean(data.name)||clean(data.display_name),nip05:clean(data.nip05),picture};
 }catch{return null;}
}
export async function loadProfiles(keys){
 if(loading)await loading;
 const needed=[...new Set(keys)].filter(k=>/^[a-f0-9]{64}$/.test(k)&&(!cache.has(k)||Date.now()-cache.get(k).at>300000)).slice(0,200);
 if(!needed.length)return;
 loading=(async()=>{for(let i=0;i<needed.length;i+=40){const authors=needed.slice(i,i+40);const results=await Promise.allSettled(['wss://purplepag.es','wss://nostr.woopod.com','wss://nos.lol'].map(relay=>relayRead(relay,{kinds:[0],authors,limit:200})));
 const newest=new Map();for(const result of results)if(result.status==='fulfilled')for(const e of result.value){if(!authors.includes(e.pubkey)||!parseProfile(e))continue;const prev=newest.get(e.pubkey);if(!prev||e.created_at>prev.created_at||(e.created_at===prev.created_at&&e.id<prev.id))newest.set(e.pubkey,e);}
 for(const key of authors)cache.set(key,{at:Date.now(),profile:newest.has(key)?parseProfile(newest.get(key)):null});
 }if(cache.size>1000)for(const key of [...cache.keys()].slice(0,cache.size-1000))cache.delete(key);})();
 try{await loading;}finally{loading=null;}
}
