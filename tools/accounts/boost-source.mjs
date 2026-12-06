import {decode} from 'nostr-tools/nip19';
import {verified,values} from './social.mjs';
export function receiptReferences(text){return [...text.matchAll(/(?:nostr:)?((?:note|nevent)1[a-z0-9]+)/gi)].flatMap(match=>{try{const d=decode(match[1]);return [{text:match[0],id:d.type==='note'?d.data:d.type==='nevent'?d.data.id:null}];}catch{return [];}}).filter(x=>x.id);}
export function cleanComment(event, audio, receipts=[]){
 let text=event.content;
 for(const ref of receiptReferences(text))if(receipts.some(e=>e.kind===9735&&e.id===ref.id))text=text.replace(ref.text,'');
 const lines=text.trimEnd().split('\n');
 while(lines.length){const line=lines.at(-1).trim();if(!line){lines.pop();continue;}let footer=line===audio;
 try{const u=new URL(line);footer ||= ['fountain.fm','www.fountain.fm'].includes(u.hostname)&&/^\/(episode|show)\//.test(u.pathname);}catch{}
 if(!footer)break;lines.pop();}
 return lines.join('\n').trim();
}
function invoiceMsats(invoice){const match=/^ln(?:bc|tb|bcrt)(\d+)([munp]?)1/.exec(invoice.toLowerCase());if(!match)return null;const units={'':100000000000n,m:100000000n,u:100000n,n:100n,p:0n};const n=BigInt(match[1]);if(match[2]==='p')return n%10n===0n?n/10n:null;return n*units[match[2]];}
export function boostDisplay(post,receipts=[]){
 const refs=receiptReferences(post.content).map(r=>r.id);
 const amounts=[];
 for(const receipt of receipts){
  if(receipt.kind!==9735||!verified(receipt)||!(values(receipt,'e').includes(post.id)||refs.includes(receipt.id)))continue;
  try{const request=verified(JSON.parse(values(receipt,'description')[0]));if(request?.kind!==9734||request.pubkey!==post.pubkey)continue;
   if(values(receipt,'p').length!==1||!values(request,'p').includes(values(receipt,'p')[0]))continue;
   const msats=invoiceMsats(values(receipt,'bolt11')[0]||'');if(!msats||msats%1000n!==0n)continue;
   const claimed=values(request,'amount')[0];if(claimed&&BigInt(claimed)!==msats)continue;
   amounts.push(msats/1000n);
  }catch{}
 }
 if(amounts.length)return {sats:amounts.reduce((a,b)=>a+b,0n).toString(),label:'Zap receipt'};
 const amount=values(post,'amount');if(values(post,'t').includes('boostagram')&&values(post,'t').includes('value4value')&&amount.length===1&&/^\d+$/.test(amount[0])&&BigInt(amount[0])>0n&&BigInt(amount[0])%1000n===0n)return {sats:(BigInt(amount[0])/1000n).toString(),label:'Reported boost'};
 return null;
}
