// A local encrypted vault, bound to this origin and a PRF-capable passkey.
// No key material or vault record is uploaded to a server or relay.
const STORE='woopod-passkey-vault-v1';
const bytes=v=>new Uint8Array(v);
const b64=v=>btoa(String.fromCharCode(...bytes(v)));
const un64=v=>Uint8Array.from(atob(v),c=>c.charCodeAt(0));
const random=n=>crypto.getRandomValues(new Uint8Array(n));
export function savedPasskey(){try{const record=JSON.parse(localStorage.getItem(STORE));return record?.v===1&&record.rpId===location.hostname?record:null;}catch{return null;}}
export function forgetPasskey(){localStorage.removeItem(STORE);}
async function encryptionKey(prf,salt){
 const material=await crypto.subtle.importKey('raw',prf,'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:new TextEncoder().encode('woopod-local-account-v1')},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
function aad(record){return new TextEncoder().encode(JSON.stringify([record.v,record.rpId,record.credentialId,record.pubkey]));}
async function evaluate(record){
 const credential=await navigator.credentials.get({publicKey:{challenge:random(32),rpId:record.rpId,allowCredentials:[{type:'public-key',id:un64(record.credentialId)}],userVerification:'required',timeout:60000,extensions:{prf:{eval:{first:un64(record.salt)}}}}});
 const output=credential?.getClientExtensionResults()?.prf?.results?.first;
 if(!output)throw Error('This passkey does not support secure account encryption. Use another sign-in method.');
 return output;
}
export async function protectAccount(secret,pubkey){
 if(!globalThis.PublicKeyCredential||!navigator.credentials)throw Error('Passkeys are not supported in this browser.');
 if(savedPasskey())throw Error('A passkey account is already saved here. Forget it before protecting another account.');
 const salt=random(32);const credential=await navigator.credentials.create({publicKey:{challenge:random(32),rp:{name:'Woopod',id:location.hostname},user:{id:random(32),name:pubkey,displayName:'Woopod profile'},pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],authenticatorSelection:{residentKey:'required',userVerification:'required'},attestation:'none',timeout:60000,extensions:{prf:{eval:{first:salt}}}}});
 if(!credential)throw Error('Passkey creation was cancelled.');
 const record={v:1,rpId:location.hostname,credentialId:b64(credential.rawId),pubkey,salt:b64(salt)};
 const prf=credential.getClientExtensionResults()?.prf;
 const output=prf?.results?.first || await evaluate(record);
 const key=await encryptionKey(output,salt);const iv=random(12);
 record.iv=b64(iv);record.ciphertext=b64(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(record)},key,secret));
 // Verify the exact persisted envelope decrypts before accepting it as saved.
 const check=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(record)},key,un64(record.ciphertext));
 if(bytes(check).some((value,index)=>value!==secret[index]))throw Error('Account encryption check failed.');
 bytes(check).fill(0);localStorage.setItem(STORE,JSON.stringify(record));
 if(localStorage.getItem(STORE)!==JSON.stringify(record))throw Error('This browser could not save the protected account.');
}
export async function unlockAccount(){
 const record=savedPasskey();if(!record)throw Error('No passkey-protected account is saved in this browser.');
 try{const output=await evaluate(record);const key=await encryptionKey(output,un64(record.salt));
 const secret=bytes(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(record.iv),additionalData:aad(record)},key,un64(record.ciphertext)));
 if(secret.length!==32){secret.fill(0);throw Error();}return {secret,pubkey:record.pubkey};
 }catch(error){if(error.name==='NotAllowedError')throw Error('Passkey unlock was cancelled or timed out.');throw Error('Could not unlock this profile. Use its private key or another sign-in method.');}
}
