/** Loading feedback follows media readiness, not a fictional download percentage. */
export function mountAudioLoading(audio, indicator, status, retry, delay=15000) {
  let timer;
  const stop=()=>{clearTimeout(timer);indicator.hidden=true;retry.hidden=true;};
  const start=()=>{
    clearTimeout(timer);indicator.hidden=false;
    timer=setTimeout(()=>{if(!indicator.hidden){status('Audio is taking longer than usual. You can keep waiting or try again.');retry.hidden=false;}},delay);
  };
  const handlers={loadstart:start,waiting:start,stalled:()=>{if(!audio.paused || audio.readyState<2) start();},
    seeking:()=>{if(!audio.paused)start();},canplay:stop,playing:stop,error:stop,ended:stop,
    pause:()=>{if(audio.readyState>=2)stop();}};
  for(const [name,fn] of Object.entries(handlers))audio.addEventListener(name,fn);
  return ()=>{stop();for(const [name,fn] of Object.entries(handlers))audio.removeEventListener(name,fn);};
}
