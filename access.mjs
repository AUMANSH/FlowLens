// Local correlation only. A nearby grant is context, not identity or proof of entry.
const WINDOW_MS=12000, MERGE_MS=25000;
export function utc(value){
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value))throw Error('Use a UTC time such as YYYY-MM-DDTHH:MM:SSZ.');
  const ms=Date.parse(value);
  if(!Number.isFinite(ms)||new Date(ms).toISOString()!==value.replace('Z','.000Z'))throw Error('Invalid calendar date or time.');
  return ms;
}
export function parseAccessLog(text){
  const obj=JSON.parse(text);
  if(!obj||typeof obj!=='object'||typeof obj.door!=='string'||!/^[a-zA-Z0-9 _-]{1,50}$/.test(obj.door.trim()))throw Error('Use a door name of 1–50 letters, numbers, spaces, underscores, or hyphens.');
  const start=utc(obj.coverageStart),end=utc(obj.coverageEnd);
  if(end<=start)throw Error('Log coverage must end after it starts.');
  if(!Array.isArray(obj.events)||obj.events.length>5000)throw Error('Provide an events array containing no more than 5,000 records.');
  const events=obj.events.map((e,i)=>{
    if(!e||!['granted','denied'].includes(e.outcome))throw Error(`Event ${i+1}: outcome must be granted or denied.`);
    const at=utc(e.time);
    if(at<start||at>end)throw Error(`Event ${i+1} falls outside the declared log coverage.`);
    return {at,outcome:e.outcome};
  }).sort((a,b)=>a.at-b.at);
  return {door:obj.door.trim(),start,end,events};
}
export function correlate(log,at,count,kind){
  if(kind!=='ready')return {state:'unverified',label:'Waiting for a stable person count'};
  if(!count)return {state:'no_detection',label:'No person detected'};
  if(!log||!Number.isFinite(at)||at-WINDOW_MS<log.start||at+WINDOW_MS>log.end)
    return {state:'uncovered',label:'Access log does not cover this time'};
  const nearby=log.events.filter(e=>Math.abs(e.at-at)<=WINDOW_MS);
  const denied=nearby.some(e=>e.outcome==='denied'), granted=nearby.some(e=>e.outcome==='granted');
  if(denied)return {state:'review',code:granted?'mixed':'denied',label:granted?'Mixed access records nearby':'Denied access record nearby'};
  if(granted)return {state:'context',label:'Grant nearby; identity not verified'};
  return {state:'review',code:'no_grant',label:'No access grant found near the detection'};
}
export function queueReview(items,decision,at,offset,count){
  if(decision.state!=='review')return items;
  const last=items.at(-1);
  if(last&&last.code===decision.code&&at>=last.lastAt&&at-last.lastAt<=MERGE_MS)
    return [...items.slice(0,-1),{...last,lastAt:at,samples:last.samples+1,peakPeople:Math.max(last.peakPeople,count)}];
  const id=(last?.id??0)+1;
  return [...items,{id,code:decision.code,reason:decision.label,firstAt:at,lastAt:at,offset,peakPeople:count,samples:1,disposition:'pending'}].slice(-100);
}
