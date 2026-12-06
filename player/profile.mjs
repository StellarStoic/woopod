/** Same public DiceBear Stack PNG profile metadata as Android UserProfile.create. */
export function profileContent(name, seed) {
  const clean = name.trim().normalize('NFC');
  if(!clean.length || clean.length > 50 || /[\u0000-\u001f\u007f-\u009f]/.test(clean)) throw Error('Choose a name between 1 and 50 characters.');
  return {name:clean,about:'#woopod clan',picture:`https://api.dicebear.com/10.x/stack/png?seed=${encodeURIComponent(seed)}&size=256`};
}
