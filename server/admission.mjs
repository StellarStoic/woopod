const fingerprint='f539154c3ce40c212f3f2e89c7b5a62a19ca6b477ee13b92096b8a95ed64de7e';
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
export async function admissionEndpoint(request,env={}) {
 const answer=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
 if(request.method!=='POST')return answer({error:'Only POST is allowed.'},405);
 if(!['https://play.woopod.com','https://woopod.com'].includes(request.headers.get('origin')))return answer({error:'Origin refused.'},403);
 if(!env.WOOPOD_APP_KEY_PEM)return answer({error:'Comment signing is not configured. Please try later.'},503);
 try{
  const reader=request.body.getReader();let total=0,chunks=[];for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>12000){await reader.cancel();return answer({error:'Message too large.'},413);}chunks.push(value);}
  const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  const event=JSON.parse(new TextDecoder().decode(bytes));
  if(!/^[a-f0-9]{64}$/.test(event.pubkey)||![0,1].includes(event.kind)||!Number.isSafeInteger(event.created_at)||Math.abs(event.created_at-Date.now()/1000)>600||typeof event.content!=='string'||new TextEncoder().encode(event.content).length>8192||!Array.isArray(event.tags)||event.tags.length>100||event.tags.some(t=>!Array.isArray(t)||t.some(x=>typeof x!=='string')||t[0]==='woopod'))return answer({error:'Invalid message.'},400);
  const encoded=env.WOOPOD_APP_KEY_PEM.replace(/-----[^-]+-----|\s/g,'');
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),{name:'ECDSA',namedCurve:'P-256'},true,['sign']);
  const jwk=await crypto.subtle.exportKey('jwk',key);delete jwk.d;delete jwk.key_ops;
  const pub=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},true,['verify']);
  if(hex(await crypto.subtle.digest('SHA-256',await crypto.subtle.exportKey('spki',pub)))!==fingerprint)return answer({error:'Comment signing is unavailable.'},503);
  const preimage=JSON.stringify([0,event.pubkey,event.created_at,event.kind,event.tags,event.content]);
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,new TextEncoder().encode(preimage));
  return answer({tag:['woopod',hex(sig)]});
 }catch{return answer({error:'Comment signing is unavailable.'},503);}
}
