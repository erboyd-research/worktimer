'use strict';
const {_electron}=require(process.env.WORKTIMER_PLAYWRIGHT || 'playwright-core');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'worktimer-sync-')),study=path.join(temp,'study'),profile=path.join(temp,'profile');
fs.mkdirSync(profile);fs.cpSync(path.join(root,'study'),study,{recursive:true});
const python=process.env.WORKTIMER_PYTHON || (process.platform==='win32'?'py':'python3');
const py=(code)=>execFileSync(python,[...(python==='py'?['-3']:[]),'-c',code],{cwd:study,windowsHide:true,encoding:'utf8'});
const today=require('../src/study-time').dayKey(Date.now()),start=Date.parse(today+'T08:00:00Z');
const records={version:2,days:{},legacyDays:{},sessions:[{id:'study',start,end:start+1800000,category:'university',running:false,note:'Study fixture'},{id:'build',start,end:start+600000,category:'commercial',running:false,note:'Build fixture'}],activeBlock:null,selectedCategory:'university'};
fs.writeFileSync(path.join(profile,'worktimer-data.json'),JSON.stringify(records));
py(`import app,json\napp.init_db()\napp.import_events([dict(id='attended',summary='COMP111 fixture',start='${today}T07:00:00+00:00',end='${today}T08:00:00+00:00',attendance='attended'),dict(id='caught-up',summary='COMP109 fixture',start='${today}T06:00:00+00:00',end='${today}T07:00:00+00:00',attendance='missed',catchup_done=True,catchup_minutes=45)])\nwith app.open_db() as db: db.execute('INSERT INTO manual_sessions(day,title,minutes) VALUES (?,?,?)',('${today}','Historic manual fixture',20))`);
let app,server;
async function launch(port){
  app=await _electron.launch({executablePath:process.env.WORKTIMER_ELECTRON || require('electron'),args:[root,'--view=ledger'],env:{...process.env,WORKTIMER_DATA_DIR:profile,WORKTIMER_LEDGER_DIR:study,WORKTIMER_LEDGER_URL:`http://127.0.0.1:${port}/`,WORKTIMER_LEDGER_AUTOSTART:'0'}});
  const page=await app.firstWindow();await page.waitForFunction(async()=> (await window.api.studySyncStatus()).state==='synced');
  await page.waitForSelector('#ledger-frame:not([hidden])');
  return {page,frame:page.frames().find(f=>f.url().startsWith(`http://127.0.0.1:${port}/`))};
}
(async()=>{
  const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
  server=spawn(python,[...(python==='py'?['-3']:[]),'-c',`import app; app.PORT=${port}; app.main()`,'serve'],{cwd:study,windowsHide:true,stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('error',reject);server.once('exit',code=>reject(new Error('Fixture server exited '+code)));});
  let {page,frame}=await launch(port);
  await frame.waitForFunction(()=>document.getElementById('study-total').textContent==='1h 30m');
  assert.equal(await frame.locator('#open-manual').count(),0);
  assert.equal(await frame.locator('#study-time-breakdown').textContent(),'30m Timer · 1h attendance');
  // Exercise the same persisted-record IPC as the Timer editor, including correction and deletion.
  assert.equal((await page.evaluate(async()=>{const d=await window.api.loadData();d.sessions[0].end=d.sessions[0].start+1200000;return window.api.saveRecords(d);})).ok,true);
  await frame.waitForFunction(()=>document.getElementById('study-total').textContent==='1h 20m');
  await page.locator('[data-workspace="timer"]').click();await page.getByRole('button',{name:'Workspace settings',exact:true}).click();
  await page.locator('[name="commercial-study"]').check();await page.getByRole('button',{name:'Save preferences',exact:true}).click();
  await page.locator('[data-workspace="ledger"]').click();await frame.waitForFunction(()=>document.getElementById('study-total').textContent==='1h 30m');
  await page.evaluate(async()=>{const d=await window.api.loadData();d.sessions=[];return window.api.saveRecords(d);});
  await frame.waitForFunction(()=>document.getElementById('study-total').textContent==='1h');
  await app.close();app=null;
  ({page,frame}=await launch(port));await frame.waitForFunction(()=>document.getElementById('study-total').textContent==='1h');
  const rows=JSON.parse(py("import app,json;print(json.dumps(app.get_state()['manual_sessions']))"));
  assert.equal(rows.length,1);assert.equal(rows[0].id,1);assert.equal(rows[0].title,'Historic manual fixture');assert.equal(rows[0].minutes,20);
  console.log('PASS: real SQLite/server/Electron bridge backfills Timer + attendance, excludes catch-up/manual logs, reconciles corrections/deletions and focus preference changes, preserves old rows, and stays idempotent after restart. Temporary data only.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(app)await app.close();if(server)server.kill();});
