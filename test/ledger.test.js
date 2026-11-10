'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { requestedView, ledgerConfig, ensureLedger } = require('../src/ledger');

test('launcher accepts only the two supported views', () => {
  assert.equal(requestedView(['app', '--view=ledger']), 'ledger');
  assert.equal(requestedView(['--view=timer']), 'timer');
  assert.equal(requestedView(['--view=https://example.com']), null);
});
test('ledger stays on loopback and uses its original data directory', () => {
  assert.equal(ledgerConfig({}).url, 'http://127.0.0.1:8765/');
  assert.equal(ledgerConfig({WORKTIMER_LEDGER_DIR:'fixture-study'}).directory,'fixture-study');
  assert.throws(() => ledgerConfig({WORKTIMER_LEDGER_URL:'https://example.com/'}), /local/);
  assert.throws(() => ledgerConfig({WORKTIMER_LEDGER_URL:'http://user:pass@127.0.0.1:8765/'}), /local/);
});
test('an existing ledger is reused without launching another server', async () => {
  let launched = 0;
  const result = await ensureLedger({url:'http://127.0.0.1:8765/',autoStart:true}, {probe:async()=>true,launch:async()=>launched++});
  assert.equal(result.ok,true); assert.equal(launched,0);
});
test('cold start launches once and waits until the server is ready', async () => {
  let launched=0, checks=0;
  const result=await ensureLedger({url:'http://127.0.0.1:8765/',autoStart:true}, {probe:async()=>++checks>=3,launch:async()=>launched++,delay:async()=>{}});
  assert.equal(result.ok,true); assert.equal(launched,1); assert.equal(checks,3);
});
test('startup failure is returned for an actionable retry state', async () => {
  const result=await ensureLedger({url:'http://127.0.0.1:8765/',autoStart:true}, {probe:async()=>false,launch:async()=>{throw new Error('missing server');}});
  assert.deepEqual(result,{ok:false,error:'missing server'});
});
