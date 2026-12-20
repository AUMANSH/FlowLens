export function inspectFrame(rgba) {
  let total = 0, squared = 0, pixels = 0;
  for (let i=0;i<rgba.length;i+=4) {
    const y=.2126*rgba[i]+.7152*rgba[i+1]+.0722*rgba[i+2];
    total+=y; squared+=y*y; pixels++;
  }
  const brightness=pixels?total/pixels:0;
  const contrast=pixels?Math.sqrt(Math.max(0,squared/pixels-brightness**2)):0;
  const reason=brightness<22?'Too dark':brightness>241?'Overexposed':contrast<9?'Very low contrast':null;
  return {brightness:Math.round(brightness),contrast:Math.round(contrast),reason};
}

export function review(detections, minimum, history, still=false) {
  const people=detections.filter(d=>d.class==='person'&&Number.isFinite(d.score)&&d.score>=minimum&&d.score<=1&&Array.isArray(d.bbox)&&d.bbox.length===4&&d.bbox.every(Number.isFinite)&&d.bbox[2]>0&&d.bbox[3]>0);
  const count=people.length;
  const recent=history.slice(-2);
  const stable=still||(recent.length===2&&recent.every(x=>x===count));
  return {people,count,stable,history:[...recent,count]};
}

export async function orchestrate({quality,detect,threshold,history,still=false,emit=()=>{},current=()=>true}) {
  emit('Quality gate','running','Measuring brightness and contrast');
  const q=quality();
  if(q.reason) {
    emit('Quality gate','review',q.reason);
    emit('Vision model','skipped','No inference on this frame');
    emit('Review agent','skipped','No count published');
    return {kind:'skipped',quality:q,history:[]};
  }
  emit('Quality gate','success',`Brightness ${q.brightness} · contrast ${q.contrast}`);
  emit('Vision model','running','Detecting people locally');
  const start=performance.now();
  let detections;
  try { detections=await detect(); }
  catch (error) { if(current()) emit('Vision model','error','Inference failed'); throw error; }
  if(!current()) return {kind:'cancelled',history:[]};
  const ms=Math.round(performance.now()-start);
  emit('Vision model','success',`Inference took ${ms} ms`);
  const value=review(detections,threshold,history,still);
  emit('Review agent',value.stable?'success':'review',value.stable
       ? still?'Single image; no temporal check':'Last three samples agree'
       :'Waiting for three matching samples');
  return {kind:value.stable?'ready':'review',ms,quality:q,...value};
}

export function accessDecision(kind, count, area) {
  if(kind!=='ready')return 'No reliable count';
  if(count===0)return 'No person detected';
  if(area==='closed')return 'Review presence in closed area';
  return 'Presence detected; authorization unknown';
}
