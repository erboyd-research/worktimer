'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const policy=require('../src/review-reminders');
const at=value=>Date.parse(value);
const event=(day,start,end,attendance='unreviewed')=>({id:day+start,start_time:day+'T'+start+'Z',end_time:day+'T'+end+'Z',attendance});
test('waits for every active event on the day to end, including already reviewed events',()=>{
  const items=[event('2026-11-05','09:00:00','10:00:00'),event('2026-11-05','16:00:00','17:00:00','attended')];
  assert.equal(policy.choose(items,policy.emptyState(),at('2026-11-05T12:00:00Z')),null);
  assert.deepEqual(policy.choose(items,policy.emptyState(),at('2026-11-05T17:00:00Z')),{day:'2026-11-05',count:1,followup:false});
});
test('cancelled future events do not block review and marked missed events are already reviewed',()=>{
  const items=[event('2026-11-05','09:00:00','10:00:00'),event('2026-11-05','16:00:00','17:00:00','cancelled')];
  assert.equal(policy.eligibleDays(items,at('2026-11-05T12:00:00Z')).length,1);
  assert.equal(policy.choose([event('2026-11-04','09:00:00','10:00:00','missed')],policy.emptyState(),at('2026-11-05T12:00:00Z')),null);
});
test('one alert across all dates each day survives a persisted/reloaded history',()=>{
  const items=[event('2026-11-03','09:00:00','10:00:00'),event('2026-11-04','09:00:00','10:00:00')],now=at('2026-11-05T12:00:00Z');
  const reminder=policy.choose(items,policy.emptyState(),now);assert.equal(reminder.day,'2026-11-04');
  const saved=JSON.parse(JSON.stringify(policy.recordShown(policy.emptyState(),reminder.day,now)));
  assert.equal(policy.choose(items,saved,now+3600000),null);
});
test('follow-up uses fresh pending counts; only two alerts are permitted for that day',()=>{
  const items=[event('2026-11-04','09:00:00','10:00:00'),event('2026-11-04','11:00:00','12:00:00')];
  let history=policy.recordShown(policy.emptyState(),'2026-11-04',at('2026-11-04T18:00:00Z'));
  items[0].attendance='attended';
  assert.deepEqual(policy.choose(items,history,at('2026-11-05T00:00:00Z')),{day:'2026-11-04',count:1,followup:true});
  history=policy.recordShown(history,'2026-11-04',at('2026-11-05T00:00:00Z'));
  assert.equal(policy.choose(items,history,at('2026-11-06T12:00:00Z')),null);
});
test('completion stops follow-ups; closed-app follow-up waits for the next day used',()=>{
  const items=[event('2026-11-04','09:00:00','10:00:00')];
  const history=policy.recordShown(policy.emptyState(),'2026-11-04',at('2026-11-04T18:00:00Z'));
  assert.equal(policy.choose(items,history,at('2026-11-08T12:00:00Z')).followup,true);
  items[0].attendance='missed';assert.equal(policy.choose(items,history,at('2026-11-08T12:00:00Z')),null);
});
test('London midnight, DST and all-day exclusive end dates match Study calendar days',()=>{
  assert.equal(policy.dayKey('2026-07-01T23:01:00Z'),'2026-07-02');
  assert.equal(policy.dayKey('2026-11-05T23:59:00Z'),'2026-11-05');
  const allDay=[{start_time:'2026-07-01',end_time:'2026-07-02',attendance:'unreviewed'}];
  assert.equal(policy.eligibleDays(allDay,at('2026-07-01T22:59:00Z')).length,0);
  assert.equal(policy.eligibleDays(allDay,at('2026-07-01T23:00:00Z')).length,1);
});
test('invalid end times fail closed and malformed reminder history is never silently reset',()=>{
  assert.equal(policy.eligibleDays([{start_time:'2026-11-04',end_time:'unknown',attendance:'unreviewed'}],at('2026-11-05T12:00:00Z')).length,0);
  assert.throws(()=>policy.choose([],{version:1,days:[]}),/unreadable/);
});
