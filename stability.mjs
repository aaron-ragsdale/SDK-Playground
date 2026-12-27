import {fingertip} from './fingertip.mjs';
export const rates=[1000,20,15,10]; // 1000 is above camera delivery, still single-flight.
export const names=['original','guarded','index','fixed','adaptive'];
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const p95=xs=>xs.length?[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*.95)-1]:null;
const targets=[[260,180],[700,180],[260,360],[700,360]];
const inside=p=>p&&p.x>=0&&p.y>=0&&p.x<=960&&p.y<=540;
export function block(rate){
 const sides=[15,16].map(id=>({id,read:fingertip(),prev:{},noise:[],zone:0}));
 const stats=Object.fromEntries(names.map(k=>[k,{steps:[],hits:[],seen:0,offsets:[]}]));
 let frames=0,first,last;
 function step(pose,original,map,elapsed,at,age,infer){
  first??=at;last=at;frames++;
  const n=Math.floor((elapsed-4000)/1800),target=targets[n];
  const result={rate:rate===1000?'open':rate,phase:elapsed<2000?'settle':elapsed<4000?'hold':'reach',target:n>=0?n+1:null};
  const display=[];
  for(const s of sides){
   const side=s.id===15?'left':'right',a=s.read(pose,s.id,at);
   const project=p=>p?map.point(p):null;
   const raw=project(original.find(h=>h.side===side)?.raw);
   const point=project(a.point),observed=a.source==='observed'&&inside(point)?point:null;
   if(inside(point))display.push({...point,side,source:a.source});
   if(elapsed>=2000&&!s.locked){
    s.zone=s.noise.length>=5?Math.max(2,Math.min(18,p95(s.noise))):6;
    s.locked=true;
   }
   const hold=(key,r)=>observed&&s.prev[key]&&distance(observed,s.prev[key])<=r?s.prev[key]:observed;
   const positions={original:raw,guarded:observed,index:project(a.index),fixed:hold('fixed',6),adaptive:hold('adaptive',s.locked?s.zone:6)};
   result[side+'_mask']=a.mask;result[side+'_source']=a.source;result[side+'_expires']=a.source==='predicted'?at+120-a.age:null;result[side+'_zone']=s.zone;
   result[side+'_display_x']=point?.x;result[side+'_display_y']=point?.y;
   for(const k of names){
    const p=positions[k],v=stats[k],prev=s.prev[k];
    s.prev[k]=inside(p)?p:null;
    if(!inside(p))continue;
    result[side+'_'+k+'_x']=p.x;result[side+'_'+k+'_y']=p.y;
    v.seen++;
    if(k==='guarded'&&prev&&elapsed>=500&&elapsed<2000)s.noise.push(distance(p,prev));
    if(elapsed>=2000&&elapsed<4000&&prev){
     const d=distance(p,prev);v.steps.push(d);

    }
    if(target&&v.hits[n]==null&&distance(p,{x:target[0],y:target[1]})<=42){
     v.hits[n]=Math.round(elapsed-4000-1800*n);v.offsets.push(age);
    }
   }
  }
  return {display,target,hit:stats.guarded.hits[n]!=null,row:{...result,elapsed,at,age,infer}};
 }
 function summary(){
  return names.map(k=>{
   const v=stats[k],hits=v.hits.filter(Number.isFinite);
   return {rate:rate===1000?'open':rate,method:k,actual_fps:last>first?1000*(frames-1)/(last-first):0,
    coverage:frames?v.seen/(2*frames):0,still_step_p95_px:p95(v.steps),still_pairs:v.steps.length,
    hits:hits.length,misses:4-hits.length,mean_reach_ms:hits.length?hits.reduce((a,b)=>a+b)/hits.length:null};
  });
 }
 return {step,summary};
}
