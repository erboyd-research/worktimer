'use strict';
const {_electron}=require(process.env.WORKTIMER_PLAYWRIGHT || 'playwright-core');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const directory=path.resolve(__dirname,'..'),assets=process.env.WORKTIMER_STUDY_ASSETS;
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'worktimer-review-test-'));
const initialNow=Date.parse('2026-11-05T00:10:00Z');
const events=[1,2].map(n=>({id:'pending-'+n,title:'Fixture lecture '+n,start_time:'2026-11-04T09:00:00Z',end_time:'2026-11-04T10:00:00Z',category:'study',attendance:'unreviewed',scheduled_minutes:60,catchup_done:0,catchup_minutes:0}));
let posts=0,app;
const server=http.createServer((request,response)=>{
  const route=new URL(request.url,'http://127.0.0.1').pathname;
  if(request.method==='POST'){posts++;response.writeHead(405);response.end();return;}
  if(route==='/api/state'){response.setHeader('Content-Type','application/json');response.end(JSON.stringify({events,manual_sessions:[]}));return;}
  const file=route==='/'?path.join(assets,'index.html'):route==='/style.css'?path.join(assets,'style.css'):route==='/app.js'?process.env.WORKTIMER_STUDY_REVIEW_JS:null;
  if(!file){response.writeHead(404);response.end();return;}
  response.setHeader('Content-Type',route.endsWith('.js')?'text/javascript':route.endsWith('.css')?'text/css':'text/html');response.end(fs.readFileSync(file));
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const env={...process.env,WORKTIMER_DATA_DIR:dataDir,WORKTIMER_LEDGER_URL:`http://127.0.0.1:${server.address().port}/`,WORKTIMER_LEDGER_AUTOSTART:'0'};
  app=await _electron.launch({executablePath:process.env.WORKTIMER_ELECTRON || require('electron'),args:[directory],env});
  const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(String(e)));
  // The real hidden-window guard must prevent claims before focus is simulated.
  assert.equal((await page.evaluate(()=>window.api.reviewReminder())).deferred,true);
  assert.equal(fs.existsSync(path.join(dataDir,'review-reminders.json')),false);
  await app.evaluate(({BrowserWindow,Notification},now)=>{
    Date.now=()=>now;
    const window=BrowserWindow.getAllWindows()[0];window.isVisible=()=>true;window.isFocused=()=>true;
    globalThis.__notifications=0;Notification.prototype.show=()=>globalThis.__notifications++;
  },initialNow);
  await page.addInitScript(({now})=>{
    window.__reviewNow=now;Date.now=()=>window.__reviewNow;
    document.hasFocus=()=>true;Object.defineProperty(document,'visibilityState',{get:()=> 'visible'});
    const original=setInterval;window.setInterval=(fn,ms,...args)=>{if(ms===30000)window.__reviewTick=fn;return original(fn,ms,...args);};
  },{now:initialNow});
  await page.reload();await page.waitForSelector('#review-reminder[open]');
  assert.match(await page.locator('#review-reminder-copy').textContent(),/Wednesday 4 November has 2 unreviewed sessions/);
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length),1);
  // One outside click dismisses the bubble without navigating or changing attendance.
  await page.mouse.click(10,150);await page.waitForFunction(()=>!document.getElementById('review-reminder').open);
  await page.reload();await page.waitForFunction(()=>typeof window.__reviewTick==='function');
  assert.equal((await page.evaluate(()=>window.api.reviewReminder())).reminder,null);
  assert.equal(await page.locator('#review-reminder').evaluate(el=>el.open),false);
  await page.locator('#toggle').click();
  await page.waitForFunction(()=>document.getElementById('timer-action').textContent==='Stop and save');
  const nextDay=Date.parse('2026-11-06T00:01:00Z');
  await app.evaluate((_electron,now)=>{Date.now=()=>now;},nextDay);
  await page.evaluate(now=>{window.__reviewNow=now;window.__reviewTick();},nextDay);
  await page.waitForSelector('#review-reminder[open]');
  assert.equal(await page.locator('#review-reminder-title').textContent(),'A little review still waiting');
  assert.equal(await page.locator('#timer-action').textContent(),'Stop and save','opening the reminder leaves the timer running');
  // The actionable reminder from Timer opens Study at the exact unreviewed date.
  await page.locator('#review-reminder-action').click();await page.waitForSelector('#ledger-frame:not([hidden])');
  const firstFrame=page.frames().find(f=>f.url().startsWith(env.WORKTIMER_LEDGER_URL));
  await firstFrame.waitForFunction(()=>document.getElementById('review-date').value==='2026-11-04');
  await page.locator('#timer-tab').click();
  const thirdDay=Date.parse('2026-11-07T00:01:00Z');
  await app.evaluate((_electron,now)=>{Date.now=()=>now;},thirdDay);
  await page.evaluate(now=>{window.__reviewNow=now;window.__reviewTick();},thirdDay);
  assert.equal((await page.evaluate(()=>window.api.reviewReminder())).reminder,null,'no third reminder for the same day');
  assert.equal(await page.locator('#timer-action').textContent(),'Stop and save');
  await page.locator('#toggle').click();
  const history=JSON.parse(fs.readFileSync(path.join(dataDir,'review-reminders.json')));
  assert.equal(history.days['2026-11-04'].shownOn.length,2);
  assert.equal(posts,0);assert.equal(await app.evaluate(()=>globalThis.__notifications),0);assert.deepEqual(errors,[]);
  await app.close();app=null;
  // Fresh profile, launched directly to Study: first reminder action routes to the exact date.
  const secondData=fs.mkdtempSync(path.join(os.tmpdir(),'worktimer-review-route-'));
  app=await _electron.launch({executablePath:process.env.WORKTIMER_ELECTRON || require('electron'),args:[directory,'--view=ledger'],env:{...env,WORKTIMER_DATA_DIR:secondData}});
  const second=await app.firstWindow();
  await app.evaluate(({BrowserWindow},now)=>{Date.now=()=>now;const window=BrowserWindow.getAllWindows()[0];window.isVisible=()=>true;window.isFocused=()=>true;},initialNow);
  await second.addInitScript(({now})=>{Date.now=()=>now;document.hasFocus=()=>true;Object.defineProperty(document,'visibilityState',{get:()=> 'visible'});},{now:initialNow});
  await second.reload();await second.waitForSelector('#review-reminder[open]');
  await second.locator('#review-reminder-action').click();await second.waitForSelector('#ledger-frame:not([hidden])');
  const frame=second.frames().find(f=>f.url().startsWith(env.WORKTIMER_LEDGER_URL));
  await frame.waitForFunction(()=>document.getElementById('review-date').value==='2026-11-04');
  assert.equal(await second.locator('#ledger-tab').getAttribute('aria-selected'),'true');
  assert.equal(await frame.locator('.event').count(),2);
  assert.equal(posts,0);
  console.log('PASS: hidden app suppressed; in-app dialog only, outside dismissal, persistence across reload, one follow-up at day rollover, no third repeat, exact Study date navigation, timer continuity, no attendance writes or desktop notifications. All data isolated.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(app)await app.close();server.close();});
