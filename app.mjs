import {inspectFrame,orchestrate,accessDecision} from './pipeline.mjs';
import {utc,parseAccessLog,correlate,queueReview} from './access.mjs?release=warehouse';
const {createElement:h,useEffect,useRef,useState}=window.React;
const steps=['Source agent','Quality gate','Vision model','Review agent'];
const roles=['Samples only the selected source.','Blocks frames that cannot be read reliably.','Runs the COCO-SSD detector on this device.','Waits for agreement before publishing a live count.'];
let loaded;
function script(url,global,hash){
  if(window[global])return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const el=document.createElement('script'); el.src=url; el.crossOrigin='anonymous'; el.integrity='sha384-'+hash;
    const timer=setTimeout(()=>{el.remove();reject(new Error('Model library download timed out.'));},20000);
    el.onload=()=>{clearTimeout(timer);resolve();};
    el.onerror=()=>{clearTimeout(timer);el.remove();reject(new Error('Could not download the model library.'));};
    document.head.append(el);
  });
}
function model(){
  if(!loaded)loaded=(async()=>{
    await script('./tensorflow-4.22.0.csp.min.js?revision=2','tf','OEOhe5zUyCP6G2jdZHMGRYamqGc46q6eB76sQSqFwyMb4E7rvVjy4K2ok0weLHNh');
    await script('https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js','cocoSsd','7qLdgfEQyO9ZQi9ArRHigK+IBto4XPk468jAqc+fnsXaZIcMAhQeLwzggRK7aESl');
    await window.tf.ready();
    return window.cocoSsd.load({base:'lite_mobilenet_v2'});
  })().catch(error=>{loaded=null;throw error;});
  return loaded;
}
const blank=()=>Object.fromEntries(steps.map((s,i)=>[s,{state:'idle',detail:roles[i]}]));
function App(){
  const [source,setSource]=useState(''), [running,setRunning]=useState(false),[pending,setPending]=useState(false),[threshold,setThreshold]=useState(.55),[area,setArea]=useState("observe");
  const [status,setStatus]=useState('Choose an image, video, or camera to begin.'),[agents,setAgents]=useState(blank);
  const [accessLog,setAccessLog]=useState(null),[startUtc,setStartUtc]=useState(''),[logNote,setLogNote]=useState('No access log loaded.'),[incidents,setIncidents]=useState([]);
  const logVersion=useRef(0);
  const [rows,setRows]=useState([]),[stats,setStats]=useState({frames:0,ready:0,review:0,skipped:0}),[last,setLast]=useState(null);
  const video=useRef(),img=useRef(),overlay=useRef(),file=useRef(),stream=useRef(null),url=useRef(null),epoch=useRef(0),busy=useRef(false),timer=useRef(null),recent=useRef([]),lastTime=useRef(-1);
  function halt(){
    epoch.current++;clearTimeout(timer.current);setPending(false);setRunning(false);
    if(stream.current)stream.current.getTracks().forEach(t=>t.stop());
    stream.current=null; if(video.current){video.current.pause();video.current.srcObject=null;}
  }
  function clear(){
    halt(); if(url.current)URL.revokeObjectURL(url.current);url.current=null;
    recent.current=[];lastTime.current=-1;setSource('');setRows([]);setLast(null);setAgents(blank());
    logVersion.current++;setAccessLog(null);setStartUtc('');setLogNote('No access log loaded.');setIncidents([]);
    setStats({frames:0,ready:0,review:0,skipped:0});setStatus('Choose an image, video, or camera to begin.');
    if(file.current)file.current.value=''; if(overlay.current)overlay.current.width=0;
  }
  useEffect(()=>()=>{epoch.current++;clearTimeout(timer.current);stream.current?.getTracks().forEach(t=>t.stop());if(url.current)URL.revokeObjectURL(url.current);},[]);
  function show(name,state,detail){setAgents(a=>({...a,[name]:{state,detail}}));}
  function paint(canvas,result){
    const out=overlay.current;out.width=canvas.width;out.height=canvas.height;
    const g=out.getContext('2d');g.drawImage(canvas,0,0);
    g.strokeStyle=result.stable?'#5de6ba':'#f4cc79';g.lineWidth=Math.max(2,canvas.width/360);g.font='14px system-ui';g.fillStyle=g.strokeStyle;
    for(const {bbox:[x,y,w,h],score} of result.people||[]){g.strokeRect(x,y,w,h);g.fillText(`Person ${Math.round(score*100)}%`,x+3,Math.max(16,y-6));}
  }
  async function run(kind,token){
    if(epoch.current!==token)return;
    const el=kind==='image'?img.current:video.current;
    const w=kind==='image'?el.naturalWidth:el.videoWidth;
    const ht=kind==='image'?el.naturalHeight:el.videoHeight;
    if(kind==='video'&&el.ended){halt();setStatus('Clip finished. Export the session log or choose another source.');return;}
    if((kind==='image'&&el.complete&&!w)||el.error){halt();setStatus('Source could not be decoded. Choose another file.');return;}
    if(busy.current||!w||!ht||(kind==='video'&&el.currentTime===lastTime.current)){
      timer.current=setTimeout(()=>run(kind,token),kl(kind));return;
    }
    if(kind==='video')lastTime.current=el.currentTime;
    busy.current=true;
    try{
      const offset=kind==='video'?el.currentTime:null;
      const canvas=document.createElement('canvas'),scale=Math.min(1,768/Math.max(w,ht));
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(ht*scale));
      canvas.getContext('2d').drawImage(el,0,0,canvas.width,canvas.height);
      const small=document.createElement('canvas');small.width=96;small.height=54;
      const ctx=small.getContext('2d',{willReadFrequently:true});ctx.drawImage(canvas,0,0,96,54);
      const pixels=ctx.getImageData(0,0,96,54).data;
      const current=()=>epoch.current===token;
      show('Source agent','success',`${canvas.width} × ${canvas.height} local sample`);
      const result=await orchestrate({quality:()=>inspectFrame(pixels),
        detect:async()=>{const detector=await model();return detector.detect(canvas,100,.20);},
        history:recent.current,threshold,still:kind==='image',current,
        emit:(...args)=>{if(current())show(...args);}});
      if(!current())return;
      recent.current=result.history;paint(canvas,result);
      const epochAt=area==='warehouse'&&offset!==null?utc(startUtc)+Math.round(offset*1000):null;
      const access=area==='warehouse'?correlate(accessLog,epochAt,result.count,result.kind):null;
      if(access?.state==='review')setIncidents(prev=>queueReview(prev,access,epochAt,offset,result.count));
      const item={time:new Date().toISOString(),source:kind,state:result.kind,observed:result.count??null,published:result.kind==='ready'?result.count:null,ms:result.ms??null,reason:result.quality.reason,accessReview:access?.label??accessDecision(result.kind,result.count,area),accessState:access?.state??null,clipOffsetSeconds:offset,sourceTime:epochAt===null?null:new Date(epochAt).toISOString()};
      setRows(prev=>[...prev,item].slice(-180));
      setStats(s=>({...s,frames:s.frames+1,[result.kind]:s[result.kind]+1}));
      setLast(item);setStatus(result.kind==='skipped'?result.quality.reason:'Analysis running on this device.');
      if(kind!=='image')timer.current=setTimeout(()=>run(kind,token),kl(kind));
      else {setRunning(false);setStatus('Image analyzed. Review or export the result. Clear the session to change confidence.');}
    }catch(error){if(epoch.current===token){halt();setStatus(`Analysis stopped: ${error.message||'model unavailable'}`);}}
    finally{busy.current=false;}
  }
  const kl=kind=>kind==='image'?125:525;
  async function start(kind){
    if(!kind||running||pending)return;
    if(area==='warehouse'){
      if(kind!=='video'||!accessLog){setStatus('Warehouse review needs a local video and a door-access log.');return;}
      try{utc(startUtc);}catch(error){setStatus(error.message);return;}
    }
    const token=++epoch.current;setPending(true);recent.current=[];lastTime.current=-1;
    try{
      if(kind==='camera'){
        if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera access requires HTTPS or localhost.');
        const cam=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:960},height:{ideal:540}},audio:false});
        if(epoch.current!==token){cam.getTracks().forEach(t=>t.stop());return;}
        stream.current=cam;video.current.srcObject=cam;
      }
      if(kind==='video'&&area==='warehouse'){
        setStatus('Loading the model before clip playback.');
        await model(); if(epoch.current!==token)return;
      }
      if(kind!=='image'){if(kind==='video'&&video.current.ended)video.current.currentTime=0;await video.current.play();}
      if(epoch.current!==token)return;
      setPending(false);setRunning(true);setStatus('Analyzing locally. The model may download on the first run.');
      run(kind,token);
    }catch(error){if(epoch.current===token){halt();setStatus(`Could not start: ${error.message}`);}}
  }
  function choose(f){
    if(!f)return;clear();
    if(!/^(image|video)\//.test(f.type)){setStatus('Choose a supported image or video.');return;}
    const link=URL.createObjectURL(f);url.current=link;
    const kind=f.type.startsWith('image/')?'image':'video';setSource(kind);
    if(kind==='image')img.current.src=link;else video.current.src=link;
    setStatus(`${kind==='image'?'Image':'Video'} loaded. Press Start analysis.`);
  }
  function selectCamera(){clear();setSource('camera');video.current.removeAttribute('src');setStatus('Press Start analysis to request camera access.');}
  async function loadLog(f){
    if(!f)return;
    const current=++logVersion.current;setAccessLog(null);
    try{
      if(f.size>1000000)throw Error('Use a JSON log under 1 MB.');
      const log=parseAccessLog(await f.text());
      if(current!==logVersion.current)return;
      setAccessLog(log);setLogNote(`${log.door}: ${log.events.length} access record(s) loaded locally.`);
    }catch(error){if(current===logVersion.current)setLogNote(`Log not loaded: ${error.message}`);}
  }
  function setDisposition(id,disposition){
    setIncidents(items=>items.map(item=>item.id===id?{...item,disposition,reviewedAt:new Date().toISOString()}:item));
  }
  function stop(){halt();recent.current=[];setStatus('Analysis stopped. No new frames are captured.');}
  function downloadable(){
    const fileUrl=URL.createObjectURL(new Blob([JSON.stringify({version:2,threshold,area,stats,logContext:accessLog?{door:accessLog.door,coverageStart:new Date(accessLog.start).toISOString(),coverageEnd:new Date(accessLog.end).toISOString()}:null,reviewQueue:incidents,samples:rows},null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=fileUrl;a.download='flowlens-session.json';a.click();setTimeout(()=>URL.revokeObjectURL(fileUrl),1000);
  }
  const points=rows.slice(-45),max=Math.max(1,...points.map(x=>x.observed??0));
  return h(React.Fragment,null,
    h('a',{className:'skip',href:'#workspace'},'Skip to workspace'),
    h('header',null,h('div',{className:'shell mast'},h('a',{href:'./index.html',className:'brand'},h('b',{'aria-hidden':true},'◉'),' FlowLens'),h('nav',{'aria-label':'Main navigation'},[['Overview','index.html'],['Live workspace','demo.html'],['Dataset & results','evidence.html'],['Run it step by step','guide.html'],['How it works','method.html']].map(([name,file])=>h('a',{key:file,href:'./'+file,'aria-current':file==='demo.html'?'page':undefined},name))))),
    h('main',{className:'shell',id:'top'},
      h('section',{className:'hero'},h('p',{className:'eyebrow'},'COMPUTER VISION / LOCAL WORKSPACE'),
        h('h1',null,'See what the model sees.'),
        h('p',{className:'lede'},'Analyze footage on your device and follow each decision, from frame quality to a count you can review.')),
      h('div',{className:'workspaceJump'},h('a',{href:'#workspace'},'Analysis controls'),h('a',{href:'#session'},'Session log & export')),h('section',{className:'controls',id:'workspace','aria-label':'Analysis controls'},
        h('div',{className:'actions'},
          h('input',{ref:file,type:'file',accept:'image/*,video/*',hidden:true,onChange:e=>choose(e.target.files[0])}),
          h('button',{onClick:()=>file.current.click()},'Open image or video'),
          h('button',{onClick:selectCamera},'Use camera'),
          h('button',{className:'primary',disabled:!source||running||pending,onClick:()=>start(source)},'Start analysis'),
          h('button',{onClick:stop,disabled:!running&&!pending},'Stop'),
          h('button',{onClick:clear,disabled:!source&&!rows.length},'Clear')),
        h('label',{className:'threshold'},'Detection confidence ',h('strong',null,Math.round(threshold*100)+'%'),h('input',{type:'range',min:.25,max:.9,step:.05,value:threshold,disabled:running||pending||rows.length>0,onChange:e=>setThreshold(Number(e.target.value))})),
        h('label',{className:'threshold'},'Area policy ',h('select',{value:area,disabled:running||pending||rows.length>0,onChange:e=>setArea(e.target.value)},h('option',{value:'observe'},'Observe only'),h('option',{value:'closed'},'Closed area'),h('option',{value:'warehouse'},'Warehouse access review'))),
        h('p',{role:'status',className:'status'},status)),
      area==='warehouse'&&h('section',{className:'card warehouseConfig','aria-label':'Warehouse review setup'},
        h('div',null,h('h2',null,'Match footage with a door log'),h('p',null,'Choose a video first, then a log from that door. No names or badge IDs needed.')),
        h('div',{className:'warehouseFields'},
          h('label',null,'Door-access JSON',h('input',{type:'file',accept:'.json,application/json',disabled:running||pending||rows.length>0,onChange:e=>loadLog(e.target.files[0])})),
          h('label',null,'Clip start time (UTC)',h('input',{type:'text',placeholder:'YYYY-MM-DDTHH:MM:SSZ',value:startUtc,onChange:e=>setStartUtc(e.target.value),disabled:running||pending||rows.length>0}))),
        h('p',{role:'status'},logNote),h('a',{href:'./guide.html#warehouse'},'Open log setup instructions ↗')),
      area==='warehouse'&&h('section',{className:'card warehouseConfig','aria-label':'Warehouse review queue'},
        h('h2',null,'Human review queue'),
        h('p',null,incidents.length?`${incidents.filter(i=>i.disposition==='pending').length} pending · ${incidents.length} total retained`:'No review items yet. Stable detections with missing or conflicting access records appear here.'),
        incidents.length>0&&h('ol',{className:'queueList'},incidents.slice().reverse().map(i=>h('li',{key:i.id},
          h('div',null,h('strong',null,i.reason),h('p',null,`Clip at ${i.offset.toFixed(1)} s · ${i.samples} sample(s) · peak ${i.peakPeople}`),h('p',null,`Recorded ${new Date(i.firstAt).toISOString()} · door ${accessLog?.door??'unknown'}`)),
          h('label',null,'Disposition ',h('select',{value:i.disposition,onChange:e=>setDisposition(i.id,e.target.value)},h('option',{value:'pending'},'Pending'),h('option',{value:'dismissed'},'Dismissed'),h('option',{value:'reviewed'},'Reviewed'),h('option',{value:'urgent'},'Urgent · manual'))))))),
      h('div',{className:'workspace'},
        h('section',{className:'card viewer','aria-label':'Frame preview'},
          h('div',{className:'cardHead'},h('h2',null,'Frame preview'),h('span',null,source?source==='camera'?'Live camera':source==='video'?'Local video':'Local image':'No source selected')),
          h('div',{className:'frame'},
            h('video',{ref:video,hidden:true,muted:true,playsInline:true,onError:()=>{if(source==='video')setStatus('That video could not be decoded. Try an MP4 supported by your browser.');}}),
            h('img',{ref:img,alt:'Selected source',hidden:true,onError:()=>{if(source==='image')setStatus('That image could not be decoded. Try a JPEG or PNG.');}}),
            h('canvas',{ref:overlay,hidden:!last,'aria-label':'Latest processed frame with person detections'}),
            !last&&h('div',{className:'placeholder'},h('span',{'aria-hidden':true},'⊕'),h('p',null,'Processed frames appear here.'))),
          last&&h('p',{className:'decision'},last.accessReview),h('div',{className:'kpis'},h('div',null,h('small',null,'Reviewed count'),h('strong',null,last?.published??'—')),h('div',null,h('small',null,'Samples'),h('strong',null,stats.frames)),h('div',null,h('small',null,'Last inference'),h('strong',null,last?.ms==null?'—':last.ms+' ms')))),
        h('section',{className:'card agents','aria-label':'Orchestration trace'},h('div',{className:'cardHead'},h('h2',null,'Orchestration trace'),h('span',null,'4 stages')),
          h('ol',null,steps.map((s,i)=>h('li',{key:s},h('span',{className:'num'},String(i+1).padStart(2,'0')),h('div',null,h('h3',null,s),h('p',null,agents[s].detail)),h('small',{className:agents[s].state},agents[s].state)))))),
      h('section',{id:'session',className:'card log'},h('div',{className:'cardHead'},h('div',null,h('h2',null,'Session log'),h('p',null,'Recent observed counts. Review and skipped samples are not published.')),h('button',{disabled:!rows.length,onClick:downloadable},'Export JSON')),
        h('div',{className:'graph'},!points.length?h('p',null,'No samples yet.'):
          h('svg',{viewBox:'0 0 600 110',role:'img','aria-label':'Recent observed counts by sample'},h('line',{x1:0,y1:100,x2:600,y2:100,stroke:'#334766'}),
            points.map((x,i)=>x.observed===null?null:h('rect',{key:i,x:Math.round(i*600/points.length),y:96-(x.observed/max)*78,width:Math.max(4,Math.floor(600/points.length)-4),height:4+(x.observed/max)*78,fill:x.state==='ready'?'#61e0bc':'#e3b66b'})))),
        h('div',{className:'tableScroll'},h('table',null,h('thead',null,h('tr',null,['Sample time','Decision','Observed','Published','Inference','Area review'].map(k=>h('th',{key:k,scope:'col'},k)))),h('tbody',null,
          rows.slice(-8).reverse().map(x=>h('tr',{key:x.time},[x.time.slice(11,23),x.state,x.observed??'—',x.published??'—',x.ms==null?'—':x.ms+' ms',x.accessReview].map((v,i)=>h('td',{key:i},v)))))))),
      h('section',{id:'method',className:'method'},h('h2',null,'What the system can tell you'),h('p',null,'FlowLens estimates how many people the model can see. The quality gate can withhold a frame. For video and camera, the review stage publishes a count only after three consecutive samples agree. This reduces flicker; it does not prove the count is correct. In Closed area mode, a stable positive count requests human review. The model cannot verify who is authorized. A still image does not get the temporal check.'),
        h('p',null,'Media stays in your browser. The first analysis downloads the public model and runtime. The export contains counts, timings and decisions, not images. No identification, tracking, or automated alerts. Use footage you have permission to process.'))),
    h('footer',null,h('div',{className:'shell'},'FLOWLENS',h('span',null,'Local processing · no uploads'))));
}
window.ReactDOM.createRoot(document.getElementById('root')).render(h(App));
