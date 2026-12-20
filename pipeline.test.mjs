import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectFrame,review,orchestrate,accessDecision} from './pipeline.mjs';
const good={brightness:100,contrast:30,reason:null};
const p={class:'person',score:.8,bbox:[0,0,50,50]};
test('rejects darkness and overexposure',()=>{
  assert.equal(inspectFrame([0,0,0,255]).reason,'Too dark');
  assert.equal(inspectFrame([255,255,255,255]).reason,'Overexposed');
});
test('rejects flat images and accepts contrast',()=>{
  assert.equal(inspectFrame([120,120,120,255]).reason,'Very low contrast');
  assert.equal(inspectFrame([60,60,60,255,180,180,180,255]).reason,null);
});
test('reviews only plausible person detections at the selected threshold',()=>{
  const next=review([p,{...p,score:.4},{...p,class:'cat'},{...p,bbox:[0,0,-2,1]}],.55,[],true);
  assert.equal(next.count,1);assert.ok(next.stable);
});
test('requires three current matching counts including zero',()=>{
  assert.equal(review([],.5,[1,0]).stable,false);
  assert.equal(review([],.5,[0,0]).stable,true);
  assert.equal(review([p],.5,[1,1]).stable,true);
});
test('skipped frames do not invoke the model and break count agreement',async()=>{
  const result=await orchestrate({quality:()=>({...good,reason:'Too dark'}),detect:()=>assert.fail(),threshold:.5,history:[1,1]});
  assert.equal(result.kind,'skipped');assert.deepEqual(result.history,[]);
});
test('discards results when a session is no longer current',async()=>{
  const result=await orchestrate({quality:()=>good,detect:async()=>[p],threshold:.5,history:[],current:()=>false});
  assert.equal(result.kind,'cancelled');
});
test('reports model errors rather than publishing a zero count',async()=>{
  const trace=[];
  await assert.rejects(orchestrate({quality:()=>good,detect:()=>Promise.reject(Error('unavailable')),history:[],emit:(...e)=>trace.push(e)}),/unavailable/);
  assert.equal(trace.at(-1)[1],'error');
});
test('closed area requests review but does not decide identity or authorization',()=>{
  assert.equal(accessDecision('ready',1,'closed'),'Review presence in closed area');
  assert.equal(accessDecision('review',1,'closed'),'No reliable count');
  assert.equal(accessDecision('ready',1,'observe'),'Presence detected; authorization unknown');
  assert.equal(accessDecision('ready',0,'closed'),'No person detected');
});
