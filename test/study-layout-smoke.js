'use strict';
const {_electron}=require(process.env.WORKTIMER_PLAYWRIGHT || 'playwright-core');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const directory=path.resolve(__dirname,'..');
const assets=process.env.WORKTIMER_STUDY_ASSETS;
if(!assets) throw new Error('Set WORKTIMER_STUDY_ASSETS to the Study source directory.');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'worktimer-study-layout-'));
const state={events:[],manual_sessions:[]};
for(let n=0;n<20;n++) state.events.push({id:'review-'+n,title:'COMP111 · Knowledge representation '+(n+1),start_time:'2026-11-03T09:00:00Z',end_time:'2026-11-03T10:00:00Z',location:'Lecture Theatre',category:'study',attendance:'unreviewed',scheduled_minutes:60,actual_minutes:null,catchup_done:0,catchup_minutes:0,url:''});
for(let n=0;n<20;n++) state.events.push({id:'catchup-'+n,title:'COMP109 · Tutorial '+(n+1),start_time:'2026-11-02T09:00:00Z',end_time:'2026-11-02T10:00:00Z',location:'',category:'study',attendance:'missed',scheduled_minutes:60,actual_minutes:null,catchup_done:n>=12?1:0,catchup_minutes:n>=12?30:0,url:''});
let writes=0,app,failNextCompletion=false;
const server=http.createServer(async(request,response)=>{
  const route=new URL(request.url,'http://127.0.0.1').pathname;
  if(request.method==='POST') {
    let body='';for await(const chunk of request)body+=chunk;
    const data=JSON.parse(body);writes++;
    if(route==='/api/event'&&data.catchup_done===true&&failNextCompletion){failNextCompletion=false;response.writeHead(503,{'Content-Type':'application/json'});response.end(JSON.stringify({error:'Fixture save unavailable'}));return;}
    if(route==='/api/event') Object.assign(state.events.find(e=>e.id===data.id),data);
    else if(route==='/api/manual') state.manual_sessions.unshift({...data,id:1,minutes:Number(data.minutes)});
    else if(route==='/api/import') {const events=JSON.parse(data.content);for(const e of events)state.events.push({id:e.id,title:e.summary,start_time:e.start,end_time:e.end,category:'study',attendance:'unreviewed',scheduled_minutes:60,catchup_done:0,catchup_minutes:0});}
    response.setHeader('Content-Type','application/json');response.end(JSON.stringify({ok:true,...state,imported:1}));return;
  }
  if(route==='/api/state'){response.setHeader('Content-Type','application/json');response.end(JSON.stringify(state));return;}
  const name={'/':'index.html','/style.css':'style.css','/app.js':'app.js'}[route];
  if(!name){response.writeHead(404);response.end();return;}
  response.setHeader('Content-Type',name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html');response.end(fs.readFileSync(path.join(assets,name)));
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  app=await _electron.launch({executablePath:process.env.WORKTIMER_ELECTRON || require('electron'),args:[directory,'--view=ledger'],env:{...process.env,WORKTIMER_DATA_DIR:dataDir,WORKTIMER_LEDGER_URL:`http://127.0.0.1:${server.address().port}/`,WORKTIMER_LEDGER_AUTOSTART:'0'}});
  const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.waitForSelector('#ledger-frame:not([hidden])');const frame=page.frames().find(f=>f.url().startsWith('http://127.0.0.1:'));
  await frame.locator('#review-date').fill('2026-11-03');await frame.locator('.event').first().waitFor();
  for(const [width,height] of [[1440,900],[1280,800],[1024,768]]) {
    await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(...size),[width,height]);
    await page.waitForFunction(expected=>Math.abs(innerWidth-expected)<25,width);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const result=await frame.evaluate(()=>({overflowX:document.documentElement.scrollWidth>innerWidth,overflowY:document.documentElement.scrollHeight>innerHeight+1,eventsScroll:document.getElementById('events').scrollHeight>document.getElementById('events').clientHeight,catchupScroll:document.getElementById('catchup-list').scrollHeight>document.getElementById('catchup-list').clientHeight,background:getComputedStyle(document.body).backgroundColor}));
    assert.equal(result.overflowX,false);assert.equal(result.overflowY,false,`${width}px keeps the outer page fitted`);assert.equal(result.eventsScroll,true);assert.equal(result.catchupScroll,true);assert.equal(result.background,'rgba(0, 0, 0, 0)');
  }
  assert.equal(await frame.locator('#catchup-list .catchup-item').count(),12);
  const queue = frame.locator('#catchup-list .catchup-item');
  await queue.nth(2).getByRole('button', {name:/^Pin /}).click();
  assert.equal(await queue.first().getAttribute('data-catchup-id'), 'catchup-2');
  await frame.goto(frame.url());
  await queue.first().waitFor();
  assert.equal(await queue.first().getAttribute('data-catchup-id'), 'catchup-2');
  await queue.locator('[data-id="catchup-4"].catchup-pin').click();
  assert.equal(await queue.first().getAttribute('data-catchup-id'), 'catchup-4');
  assert.equal(await frame.locator('.catchup-up-next').count(), 1);
  await queue.first().getByRole('button', {name:/^Unpin /}).click();
  assert.equal(await queue.first().getAttribute('data-catchup-id'), 'catchup-0');
  await frame.locator('#review-date').fill('2026-11-03');
  assert.equal(await frame.locator('.catchup-minutes').count(),0);
  const action=await frame.locator('.catchup-done').first().boundingBox();assert.ok(action.height>=44);assert.ok(action.width>=108);
  failNextCompletion=true;await frame.locator('.catchup-done').first().click();await frame.locator('#toast').getByText('Fixture save unavailable',{exact:true}).waitFor();assert.equal(await frame.locator('.catchup-item').count(),12,'failed saves leave the item in the queue');
  await frame.locator('#catchup-history summary').click();
  assert.equal(await frame.locator('.history-row').count(),5);
  await frame.getByRole('button',{name:'Older ›',exact:true}).click();assert.equal(await frame.locator('.history-row').count(),3);
  await frame.locator('.history-row button').first().click();
  await frame.waitForFunction(()=>document.querySelectorAll('#catchup-list .catchup-item').length===13);
  assert.equal(await frame.locator('#catchup-history').getAttribute('open'),null);
  await frame.locator('.catchup-done').first().click();
  await frame.waitForFunction(()=>document.querySelectorAll('#catchup-list .catchup-item').length===12);
  await frame.locator('#toast').getByRole('button',{name:'Undo',exact:true}).click();
  await frame.waitForFunction(()=>document.querySelectorAll('#catchup-list .catchup-item').length===13);
  await page.emulateMedia({reducedMotion:'reduce'});await frame.locator('.catchup-done').first().click();
  await frame.waitForFunction(()=>document.querySelectorAll('#catchup-list .catchup-item').length===12);
  assert.deepEqual(await frame.locator('footer').evaluate(el=>({background:getComputedStyle(el).backgroundColor,blur:getComputedStyle(el).backdropFilter})),{background:'rgba(0, 0, 0, 0)',blur:'none'});
  await frame.locator('#events .event').first().getByRole('button',{name:'Attended',exact:true}).click();
  await frame.waitForFunction(()=>document.querySelector('#events .minutes-edit'));
  assert.equal(await frame.locator('#open-manual').count(),0,'manual Study logging was removed');
  assert.equal(await frame.locator('#study-total').textContent(),'1h','completed catch-up time is excluded');
  await frame.locator('#open-import').click();
  await frame.locator('#calendar-file').setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify([{id:'imported-fixture',summary:'Imported fixture',start:'2026-11-03T11:00:00Z',end:'2026-11-03T12:00:00Z'}]))});
  await frame.locator('#import-form').getByRole('button',{name:'Import calendar',exact:true}).click();await frame.locator('#import-result').getByText(/1 events imported/).waitFor();
  await frame.getByRole('button',{name:'Close calendar import',exact:true}).click();
  await page.locator('#theme-toggle').click();await frame.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
  assert.match(await frame.locator('html').evaluate(el=>getComputedStyle(el).getPropertyValue('--card')),/29,24,37/);
  await page.locator('#theme-toggle').click();await frame.waitForFunction(()=>document.documentElement.dataset.theme==='light');
  if(process.env.WORKTIMER_STUDY_PREVIEW){const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));fs.writeFileSync(process.env.WORKTIMER_STUDY_PREVIEW,Buffer.from(png,'base64'));}
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(390,700));
  await page.waitForFunction(()=>innerWidth<=390);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await frame.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await frame.locator('#open-import').isVisible(),true);
  await frame.locator('#open-import').click();assert.equal(await frame.locator('#import-dialog').isVisible(),true);await frame.getByRole('button',{name:'Close calendar import',exact:true}).click();
  assert.equal(writes,7);assert.deepEqual(errors,[]);
  console.log('PASS: Study fits 1440/1280/1024 desktop windows with independent lists; responsive narrow layout, transparent shared backdrop, both themes, 44px Done action, Undo, reduced motion, paged/reopenable history and transparent footer, attendance, Timer-only manual-time source and calendar import. All writes went to in-memory fixture only.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(app)await app.close();server.close();});
