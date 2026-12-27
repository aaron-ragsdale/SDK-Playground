import assert from 'node:assert/strict';
import {rates,block} from './stability.mjs';
const map={point:p=>({x:p.x*960,y:p.y*540})};
for(const rate of rates){
 const pose=[],run=block(rate);
 const put=(x,y)=>{for(const i of [15,17,19,21])pose[i]={x:x/960,y:y/540}};
 const step=t=>run.step(pose,[{side:'left',raw:pose[15]}],map,t,t,25,20);
 for(let t=0;t<4000;t+=1000/Math.min(30,rate)){put(460+Math.sin(t)*2,240);step(t)}
 put(260,180);pose[17]=null;
 const lost=step(4000);
 assert.equal(lost.hit,false);
 put(260,180);assert(step(4100).hit);
 put(700,180);assert(step(5900).hit);
 put(260,360);assert(step(7700).hit);
 put(700,360);assert(step(9500).hit);
 const rows=run.summary();
 assert.equal(rows.length,5);
 assert(rows.every(r=>r.hits===4&&r.misses===0));
 assert.equal(rows.find(r=>r.method==='fixed').still_step_p95_px,0);
 assert(rows.find(r=>r.method==='original').still_step_p95_px>0);
}
