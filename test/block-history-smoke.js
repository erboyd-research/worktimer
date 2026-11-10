'use strict';
const {_electron}=require(process.env.WORKTIMER_PLAYWRIGHT||'playwright-core');
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const dataDir=fs.mkdtempSync(path.join(require('os').tmpdir(),'worktimer-block-history-'));
const start=new Date(); start.setHours(9,0,0,0);
const sessions=Array.from({length:30},(_,i)=>({id:'checkpoint-'+i,blockId:'original-block',category:'university',note:'Focus block',start:start.getTime()+i*30000,end:start.getTime()+(i+1)*30000,running:false}));
fs.writeFileSync(path.join(dataDir,'worktimer-data.json'),JSON.stringify({version:2,days:{},legacyDays:{},sessions}));
(async()=>{
 const app=await _electron.launch({executablePath:process.env.WORKTIMER_ELECTRON||require('electron'),args:[path.resolve(__dirname,'..')],env:{...process.env,WORKTIMER_DATA_DIR:dataDir}});
 try {
  const page=await app.firstWindow(); const errors=[]; page.on('pageerror',e=>errors.push(String(e)));
  await page.waitForFunction(()=>document.querySelector('#university-today').textContent==='15 / 90 min');
  assert.equal(await page.locator('.session-row').count(),1);
  assert.match(await page.locator('.session-row strong').textContent(),/Focus block · 15m/);
  await page.getByText('Edit',{exact:true}).click();
  await page.locator('#session-note').fill('Poster focus');
  await page.locator('#session-form button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Saved'));
  assert.equal(await page.locator('.session-row').count(),1);
  assert.equal(await page.locator('#university-today').textContent(),'15 / 90 min');
  let stored=JSON.parse(fs.readFileSync(path.join(dataDir,'worktimer-data.json')));
  assert.equal(stored.sessions.length,1); assert.equal(stored.sessions[0].segments.length,30);
  await page.getByText('Edit',{exact:true}).click();
  const p=n=>String(n).padStart(2,'0');
  const stamp=`${start.getFullYear()}-${p(start.getMonth()+1)}-${p(start.getDate())}T09:10`;
  await page.locator('#session-end').fill(stamp);
  await page.locator('#session-form button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#university-today').textContent==='10 / 90 min');
  await page.getByText('Delete',{exact:true}).click(); await page.locator('#confirm-delete').click();
  await page.waitForFunction(()=>document.querySelector('#university-today').textContent==='0 / 90 min');
  assert.deepEqual(errors,[]);
  console.log('PASS: 30 existing checkpoints display as one 15m block; rename preserves intervals; edit/delete update whole block and goals');
 } finally {await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
