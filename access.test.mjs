import assert from 'node:assert/strict';
import {test} from 'node:test';
import {utc,parseAccessLog,correlate,queueReview} from './access.mjs';
const t='2026-12-20T20:00:30Z', ms=utc(t);
const log=(events=[])=>parseAccessLog(JSON.stringify({door:'Dock A',coverageStart:'2026-12-20T20:00:00Z',coverageEnd:'2026-12-20T20:02:00Z',events}));
test('requires an explicit and valid UTC clock',()=>{assert.throws(()=>utc('2026-12-20T20:00:30'));assert.throws(()=>utc('2026-02-31T20:00:00Z'));});
test('rejects out-of-coverage records',()=>assert.throws(()=>log([{time:'2026-12-20T19:59:00Z',outcome:'granted'}]),/coverage/));
test('validates outcomes and drops unnecessary identifiers',()=>{assert.throws(()=>log([{time:t,outcome:'unknown'}]),/outcome/);assert.deepEqual(log([{time:t,outcome:'granted',badge:'not needed'}]).events,[{at:ms,outcome:'granted'}]);});
test('does not infer no match when coverage is incomplete',()=>assert.equal(correlate(log(),ms-28000,1,'ready').state,'uncovered'));
test('requires stable detections before comparing access records',()=>assert.equal(correlate(log(),ms,2,'review').state,'unverified'));
test('reports a grant as context rather than recognized identity',()=>assert.equal(correlate(log([{time:t,outcome:'granted'}]),ms,1,'ready').state,'context'));
test('review distinguishes denied or conflicting records from absent records',()=>{
  assert.equal(correlate(log(),ms,1,'ready').code,'no_grant');
  assert.equal(correlate(log([{time:t,outcome:'denied'}]),ms,1,'ready').code,'denied');
  assert.equal(correlate(log([{time:t,outcome:'denied'},{time:t,outcome:'granted'}]),ms,1,'ready').code,'mixed');
});
test('consolidates nearby matching reviews but preserves reviewer decisions',()=>{
  const choice=correlate(log(),ms,1,'ready');
  const first=queueReview([],choice,ms,30,1);
  first[0].disposition='reviewed';
  const again=queueReview(first,choice,ms+3000,33,2);
  assert.equal(again[0].samples,2);assert.equal(again[0].disposition,'reviewed');assert.equal(again[0].peakPeople,2);
  assert.equal(queueReview(again,choice,ms+40000,70,1).length,2);
});
