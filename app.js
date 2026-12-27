import {block as startBlock,rates} from './stability.mjs';
import {createVision,createTracker,cameraMap} from './vendor/vision/index.js';
const $=id=>document.getElementById(id),video=$('video'),canvas=$('scene'),ctx=canvas.getContext('2d'),W=960,H=540;
const SDK='60363e8228db4fd9ed3f5a008d167e51284fac3e';
const settingIds=['model','processor','engine','resolution','limit','adaptive','point','filter','light'];
let session=null,token=0,state='off',frame=null,received=0,mode='track',lastDraw=0,drawTimes=[],gaps=[],samples=[],events=[],recording=false,started=0,config={},timingWindow=[],lastDiag=0,epoch=performance.now();
let hit=0,dragged=null,dwell=null,block={x:260,y:365},targetIndex=0,followSum=0,followN=0;
const targets=[[.22,.23],[.78,.23],[.76,.73],[.24,.73],[.5,.42]];
const moves={track:['Free tracking','Move your hands and compare the blue and pink cursors.'],touch:['Touch targets','Touch the green target with either cursor. The next target appears after each hit.'],follow:['Follow target','Follow the moving circle with either hand. Distance is cursor-to-target error, not ground truth.'],drag:['Grab & move','Hover over the block for 350 ms to grab it, then carry it to the outlined area. Losing tracking releases it.'],cross:['Cross-body','Cross your arms slowly, then quickly. Watch whether cursor identities stay consistent.']};
const liveOptions=()=>Object.fromEntries([...settingIds,'background','raw','speed','objects','cpu','renderCap'].map(k=>[k,$(k).type==='checkbox'?$(k).checked:$(k).value]));
function event(type,detail={}){if(recording)events.push({ms:performance.now()-started,type,...detail});}
const lab=new URLSearchParams(location.search).has('stability');
let experiment=null,view=null;
function labSetup(){
 if(!lab)return;
 $('tests').hidden=true;$('tests').style.display='none';
 $('labLink').textContent='Back to playground';$('labLink').href='./';
 $('model').value='lite';$('adaptive').checked=false;
 $('point').value='centroid';$('filter').value='raw';
 for(const k of ['model','adaptive','point','filter','limit'])$(k).disabled=true;
 if($('limit').value!=='1000')$('limit').add(new Option('Rate sweep','1000'));$('limit').value='1000';
 $('taskTitle').textContent='Hand stability · 4 rounds';
 $('taskHint').textContent='Start camera, then select Begin. Hold both hands still for 4 seconds, then reach into each circle. Hollow cursors cannot touch targets.';
 $('reset').textContent='Begin';$('reset').disabled=state!=='live';
 $('record').hidden=true;$('record').style.display='none';
 $('recStatus').textContent=samples.length?'Export your measurements below.':'Recording starts with Begin. No camera images saved.';
}
function beginSweep(){
 if(state!=='live'||experiment)return;
 $('record').onclick();recMeta.experiment='stability-v1';
 experiment={i:0};view=null;$('reset').disabled=true;
 $('labResults').replaceChildren();nextRate();
}
function nextRate(){
 const rate=rates[experiment.i];
 session.setLimit(rate);experiment.run=startBlock(rate);experiment.start=null;view=null;
 $('taskTitle').textContent='Round '+(experiment.i+1)+' / 4 · '+(rate===1000?'Open rate':rate+' FPS ceiling');
 $('taskHint').textContent='Hold both hands still at shoulder height until the targets appear.';
 event('rate',{rate:rate===1000?'open':rate});
}
function labFrame(f,s){
 if(!experiment)return;
 if(experiment.start===null){
   if(!f.ready||f.hands.length<2){$('status').textContent='Waiting for both hands. Keep shoulders in view.';return}
   experiment.start=received;
 }
 const elapsed=received-experiment.start;
 if(elapsed>=11200){
   const rows=experiment.run.summary();
   for(const row of rows)samples.push({kind:'comparison',ms:received-started,...row});
   const group=document.createElement('div');
   const num=x=>x==null?'—':x.toFixed(1);
   group.textContent=rows[0].rate+' · '+num(rows[0].actual_fps)+' FPS | '+rows.map(r=>r.method+' '+num(r.still_step_p95_px)+' px · '+r.hits+'/4').join('  /  ');
   $('labResults').append(group);
   if(++experiment.i<rates.length){nextRate();return}
   experiment=view=null;session.setLimit(1000);stopRecording();$('reset').disabled=false;$('reset').textContent='Repeat';
   $('taskTitle').textContent='Complete · export JSON before repeating';
   $('taskHint').textContent='Each line shows actual pose FPS, 95th percentile still movement and contacts. A dash means insufficient samples.';
   $('status').textContent='Finished. Compare hit timing, visibility and motion together.';return;
 }
 const map=cameraMap(video.videoWidth||W,video.videoHeight||H,W,H);
 view=experiment.run.step(f.pose,f.hands,map,elapsed,f.at,s.age,s.inference);
 samples.push({kind:'stability',ms:received-started,...view.row});
 if(view.target&&view.row.target===1)$('taskHint').textContent='Touch each circle once. It turns green on contact.';
 $('status').textContent=view.target?'Reach into each circle with either hand.':'Hold still · '+Math.ceil((4000-elapsed)/1000)+' s';
}
function labDraw(fresh){
 if(view?.target){
  const [x,y]=view.target;
  circle(x,y,42,view.hit?'#51ffad99':'#3b9b7044',view.hit?'#ffffff':'#81f6b7');
 }
 if(!view?.target)label(view?'Hold still  '+Math.ceil((4000-view.row.elapsed)/1000):'Show both hands',26,46);
 if(fresh)for(const p of view?.display||[]){
  if(p.source==='predicted'&&performance.now()>view.row[p.side+'_expires'])continue;
  const color=p.side==='left'?'#5bd4ff':'#ff92bd';
  circle(p.x,p.y,17,p.source==='predicted'?'transparent':color,color);
 }
}

function reset(){hit=0;targetIndex=0;dragged=null;dwell=null;block={x:260,y:365};followSum=followN=0;epoch=performance.now();event('reset',{mode});}
function stop(reason='Camera stopped.'){
 token++;session?.stop();session=null;state='off';frame=null;timingWindow=[];stopRecording();settingIds.forEach(k=>$(k).disabled=false);$('start').textContent='Start camera';$('empty').hidden=false;$('live').textContent='CAMERA OFF';$('record').disabled=true;$('status').textContent=reason;$('actual').textContent='No active session';video.style.opacity='0';reset();experiment=view=null;labSetup();
}
async function start(){
 if(state!=='off'){stop();return}
 if(!navigator.mediaDevices?.getUserMedia){$('status').textContent='Camera requires HTTPS or localhost.';return}
 const t=++token;state='opening';$('start').textContent='Cancel';$('status').textContent='Requesting camera and loading the model…';$('empty').hidden=true;$('live').textContent='LOADING';
 settingIds.forEach(k=>$(k).disabled=true);
 config=liveOptions();timingWindow=[];drawTimes=[];gaps=[];frame=null;reset();
 const tracked=createTracker();
 const adapter={reset(){tracked.reset()},update(poses,at,opts){return {...tracked.update(poses,at,{...opts,mirror:false,aspect:video.videoWidth/video.videoHeight||16/9}),pose:poses?.[0]||null}}};
 const opts={model:config.model,processor:config.processor,engine:config.engine,resolution:+config.resolution,limit:+config.limit,fps:30,adaptiveRate:config.adaptive,point:config.point,filter:config.filter,light:config.light,mirror:false};
 try{
  session=createVision(video,opts,(f,s)=>{
   if(t!==token)return;
   received=performance.now();frame=f;
   if(lab&&!f.stale)labFrame(f,s);
   if(f.stale){dragged=null;dwell=null;return}
   timingWindow.push({at:received,inference:s.inference,age:s.age});if(timingWindow.length>240)timingWindow.shift();
   if(recording&&samples.length<60000) samples.push({kind:'pose',ms:received-started,mode,background:$('background').value,engine:s.engine,delegate:s.processor,camera_fps:s.cameraFPS,pose_fps:s.fps,inference_ms:s.inference,age_ms:s.age,skipped_total:s.skipped,stale_total:s.stale,rate_cap:s.rateLimit??+config.limit,ready:f.ready,landmarks:f.hands?.length??0,left_x:f.hands?.find(h=>h.side==='left')?.x??null,left_y:f.hands?.find(h=>h.side==='left')?.y??null,right_x:f.hands?.find(h=>h.side==='right')?.x??null,right_y:f.hands?.find(h=>h.side==='right')?.y??null});
  },err=>{if(t===token)stop('Tracking stopped: '+err.message)},adapter);
  await session.start();
  if(t!==token)return;
  state='live';if(lab)$('reset').disabled=false;$('start').textContent='Stop camera';$('live').textContent='LIVE';$('record').disabled=false;$('status').textContent='Move into view. Hand identity and accuracy are unverified.';
 }catch(e){if(t===token)stop('Camera setup failed: '+e.message)}
}
$('start').onclick=start;
$('reset').onclick=lab?beginSweep:reset;labSetup();
for(const b of document.querySelectorAll('#tests button'))b.onclick=()=>{mode=b.dataset.mode;for(const c of document.querySelectorAll('#tests button'))c.setAttribute('aria-pressed',String(c===b));$('taskTitle').textContent=moves[mode][0];$('taskHint').textContent=moves[mode][1];reset();event('mode',{mode});};
for(const k of ['speed','objects','cpu'])$(k).oninput=()=>{$(k+'Out').textContent=$(k).value+({speed:'×',objects:'',cpu:' ms'})[k]};
for(const k of ['background','raw','speed','objects','cpu','renderCap'])$(k).onchange=()=>event('setting',{name:k,value:liveOptions()[k]});
$('clearStress').onclick=()=>{for(const k of ['cpu','objects']){$(k).value=0;$(k).oninput()}event('clearStress')};
function stopRecording(){if(!recording)return;event('stop');recording=false;$('record').textContent='Record';$('recStatus').textContent=samples.length+' samples saved in memory';$('csv').disabled=$('json').disabled=!samples.length;}
let recMeta={};
$('record').onclick=()=>{if(recording){stopRecording();return}samples=[];events=[];started=performance.now();recMeta={sdk:SDK,startedAt:new Date().toISOString(),userAgent:navigator.userAgent,logicalCores:navigator.hardwareConcurrency??null,deviceMemory:navigator.deviceMemory??null,configuration:liveOptions(),camera:video.srcObject?.getVideoTracks()[0]?.getSettings()??{},viewport:{width:W,height:H}};delete recMeta.camera.deviceId;delete recMeta.camera.groupId;recording=true;$('record').textContent='Stop recording';$('csv').disabled=$('json').disabled=true;event('start',{mode});};
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
$('json').onclick=()=>download('sdk-playground.json',JSON.stringify({schema:'oss-playground-v1',metadata:recMeta,samples,events},null,2),'application/json');
$('csv').onclick=()=>{const rows=[...samples,...events.map(e=>({kind:'event',...e}))].sort((a,b)=>a.ms-b.ms);const keys=[...new Set(rows.flatMap(Object.keys))];const q=v=>'"'+String(v??'').replaceAll('"','""')+'"';download('sdk-playground.csv',[keys.join(','),...rows.map(r=>keys.map(k=>q(r[k])).join(','))].join('\n'),'text/csv')};
const edges=[[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[15,19],[16,20],[0,11],[0,12]];
function circle(x,y,r,fill,stroke){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=3;ctx.stroke()}}
function dist(p,q){return Math.hypot(p.x-q.x,p.y-q.y)}
function grid(){ctx.fillStyle='#101b20';ctx.fillRect(0,0,W,H);ctx.strokeStyle='#25383c';ctx.lineWidth=1;ctx.beginPath();for(let x=0;x<W;x+=40){ctx.moveTo(x,0);ctx.lineTo(x,H)}for(let y=0;y<H;y+=40){ctx.moveTo(0,y);ctx.lineTo(W,y)}ctx.stroke()}
function label(s,x,y){ctx.fillStyle='#d5e7df';ctx.font='bold 19px system-ui';ctx.fillText(s,x,y)}
function draw(now){
 requestAnimationFrame(draw);
 if(now-lastDraw<1000/+$('renderCap').value-2)return;
 if(lastDraw){gaps.push(now-lastDraw);if(gaps.length>180)gaps.shift()}
 lastDraw=now;drawTimes.push(now);drawTimes=drawTimes.filter(t=>now-t<1000);
 const bg=$('background').value;ctx.clearRect(0,0,W,H);
 // The camera is a separate DOM layer. SDK inference never receives this canvas.
 video.style.opacity=state==='live'?(bg==='live'?'1':bg==='transparent'?'.32':'0'):'0';
 if(!['live','transparent'].includes(bg)||state!=='live')grid();
 if(bg==='transparent'){ctx.fillStyle='#17352a33';ctx.fillRect(0,0,W,H)}
 const map=cameraMap(video.videoWidth||W,video.videoHeight||H,W,H);
 const fresh=state==='live'&&frame&&!frame.stale&&now-received<220;
 if(lab&&experiment)labDraw(fresh);
 const hands=fresh&&!lab?(frame.hands||[]).map(h=>({...h,...map.point(h),sourceX:h.x,sourceY:h.y})).filter(h=>h.x>=0&&h.x<=W&&h.y>=0&&h.y<=H):[];
 if(fresh&&bg==='skeleton'&&frame.pose){ctx.strokeStyle='#82c9b2';ctx.lineWidth=4;for(const [a,b] of edges){const p=frame.pose[a],q=frame.pose[b];if(!p||!q||(p.visibility??1)<.55||(q.visibility??1)<.55)continue;const u=map.point(p),v=map.point(q);ctx.beginPath();ctx.moveTo(u.x,u.y);ctx.lineTo(v.x,v.y);ctx.stroke()}}
 const elapsed=(now-epoch)/1000,active=state==='live';
 if(mode==='touch'&&active){const [x,y]=targets[targetIndex%targets.length],p={x:x*W,y:y*H};circle(p.x,p.y,30,'#3b9b7044','#81f6b7');if(hands.some(h=>dist(h,p)<30)){hit++;targetIndex++;event('touch',{hit})}label('Hits '+hit,20,H-20)}
 if(mode==='follow'&&active){const t=elapsed*+$('speed').value,p={x:W*(.5+.32*Math.sin(t)),y:H*(.5+.29*Math.sin(t*1.6))};circle(p.x,p.y,25,'#3b9b7044','#81f6b7');if(hands.length){followSum+=Math.min(...hands.map(h=>dist(h,p)));followN++}label('Mean cursor distance '+(followN?(followSum/followN).toFixed(1)+' px':'–'),20,H-20)}
 if(mode==='drag'&&active){const goal={x:740,y:145};ctx.setLineDash([9,7]);ctx.strokeStyle='#93ecb4';ctx.strokeRect(goal.x-45,goal.y-45,90,90);ctx.setLineDash([]);if(dragged){const h=hands.find(h=>h.key===dragged);if(h){block={x:h.x,y:h.y};if(dist(block,goal)<38){hit++;event('delivery',{hit});dragged=dwell=null;block={x:260,y:365}}}else{event('trackingRelease');dragged=dwell=null}}else{const h=hands.find(h=>dist(h,block)<36);if(!h)dwell=null;else if(dwell?.key!==h.key)dwell={key:h.key,at:now};else if(now-dwell.at>=350){dragged=h.key;dwell=null;event('grab',{hand:h.side})}}ctx.fillStyle=dragged?'#ffd280':'#d6a558';ctx.fillRect(block.x-25,block.y-25,50,50);label('Delivered '+hit,20,H-20)}
 for(const h of hands){const color=h.side==='left'?'#5bd4ff':'#ff92bd';if($('raw').checked&&h.raw){const r=map.point(h.raw);ctx.strokeStyle='#ffb366';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(r.x-7,r.y);ctx.lineTo(r.x+7,r.y);ctx.moveTo(r.x,r.y-7);ctx.lineTo(r.x,r.y+7);ctx.stroke()}circle(h.x,h.y,17,color+'33',color);circle(h.x,h.y,3,color);ctx.font='bold 13px system-ui';ctx.fillStyle=color;ctx.fillText(h.side==='left'?'L':'R',h.x+21,h.y+4)}
 for(let i=0,n=+$('objects').value;i<n;i++){const x=(i*97+elapsed*(23+i%80))%W,y=(i*67+Math.sin(elapsed+i)*30+H)%H;circle(x,y,3+i%9,'#8cd1bc55')}
 const busy=+$('cpu').value;if(busy){const until=performance.now()+busy;while(performance.now()<until){Math.sqrt(12345)}}
 if(now-lastDiag>=500){lastDiag=now;updateDiagnostics(now,lab?(fresh?view?.display.length||0:0):hands.length)}
}
const pct=(a,p)=>a.length?[...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]:null;
function updateDiagnostics(now,n){const s=session?.stats;timingWindow=timingWindow.filter(x=>now-x.at<5000);
 const fmt=x=>x==null?'–':x+' ms';
 $('camera').textContent=s?.cameraFPS??'–';$('pose').textContent=s?.fps??'–';$('render').textContent=drawTimes.length;$('infer').textContent=fmt(pct(timingWindow.map(x=>x.inference),.95));$('age').textContent=fmt(pct(timingWindow.map(x=>x.age),.95));$('skip').textContent=s?.skipped??'–';
 if(s){$('actual').textContent=s.engine+' / '+s.processor+' · '+s.width+'×'+s.height+' · cap '+(s.rateLimit??config.limit)+' FPS'+(s.fallback?' · fallback: '+s.fallback:'');$('counts').textContent=n+' visible cursors · '+s.stale+' stale · render gap p95 '+Math.round(pct(gaps,.95)||0)+' ms'}
 if(recording){if(samples.length>=60000){stopRecording();return}$('recStatus').textContent=((now-started)/1000).toFixed(1)+' s · '+samples.length+' samples';samples.push({kind:'summary',ms:now-started,mode,...liveOptions(),actual_engine:s?.engine,actual_delegate:s?.processor,render_fps:drawTimes.length,camera_fps:s?.cameraFPS,pose_fps:s?.fps,render_gap_p95_ms:pct(gaps,.95),render_gaps_over_50:gaps.filter(x=>x>50).length,inference_p95_ms:pct(timingWindow.map(x=>x.inference),.95),age_p95_ms:pct(timingWindow.map(x=>x.age),.95),rate_cap:s?.rateLimit,skipped_total:s?.skipped,stale_total:s?.stale,hands:n,hit_count:hit,follow_mean_px:followN?followSum/followN:null})}
}
window.addEventListener('pagehide',()=>stop());requestAnimationFrame(draw);
