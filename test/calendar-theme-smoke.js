'use strict';
const {_electron}=require(process.env.WORKTIMER_PLAYWRIGHT || 'playwright-core');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const directory=path.resolve(__dirname,'..');
const ledgerDirectory=process.env.WORKTIMER_LEDGER_FIXTURE_ASSETS || path.resolve(directory,'..','ledger-calendar-theme');
const ledgerOriginal=process.env.WORKTIMER_LEDGER_FIXTURE_HTML;
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'worktimer-theme-'));
fs.writeFileSync(path.join(dataDir,'background.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#616681"/></svg>');
fs.writeFileSync(path.join(dataDir,'worktimer-data.json'),JSON.stringify({days:{},background:'background.svg'}));
const server=http.createServer((request,response)=>{
  const route=new URL(request.url,'http://127.0.0.1').pathname;
  if(route==='/api/state') {response.setHeader('Content-Type','application/json');response.end(JSON.stringify({events:[],manual_sessions:[]}));return;}
  const file=route==='/'?ledgerOriginal:route==='/app.js'?path.join(ledgerDirectory,'app.js'):route==='/style.css'?path.join(ledgerDirectory,'style.css'):null;
  if(!file) {response.writeHead(404);response.end();return;}
  response.setHeader('Content-Type',route.endsWith('.js')?'text/javascript':route.endsWith('.css')?'text/css':'text/html');response.end(fs.readFileSync(file));
});
const executablePath=process.env.WORKTIMER_ELECTRON || require('electron');
let app;
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const env={...process.env,WORKTIMER_DATA_DIR:dataDir,WORKTIMER_LEDGER_URL:`http://127.0.0.1:${server.address().port}/`,WORKTIMER_LEDGER_AUTOSTART:'0'};
  const launch=()=>_electron.launch({executablePath,args:[directory],env});
  app=await launch();let page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.waitForFunction(()=>document.querySelector('#timer-action').textContent==='Start stopwatch');
  const background=()=>page.locator('#backdrop').evaluate(el=>{const s=getComputedStyle(el);return {image:s.backgroundImage,filter:s.filter,position:s.backgroundPosition,size:s.backgroundSize};});
  const original=await background();assert.match(original.image,/background.svg/);
  await page.locator('#toggle').click();
  await page.getByRole('button',{name:'Switch to dark mode',exact:true}).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');assert.deepEqual(await background(),original);
  await page.locator('#ledger-tab').click();await page.waitForSelector('#ledger-frame:not([hidden])');
  const frame=page.frames().find(f=>f.url().startsWith(env.WORKTIMER_LEDGER_URL));assert.ok(frame);
  await frame.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
  assert.equal(await frame.evaluate(()=>typeof window.api),'undefined');
  await page.getByRole('button',{name:'Switch to light mode',exact:true}).click();
  await frame.waitForFunction(()=>document.documentElement.dataset.theme==='light');assert.deepEqual(await background(),original);
  await page.getByRole('button',{name:'Switch to dark mode',exact:true}).click();await frame.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
  await page.locator('#calendar-open').click();await page.locator('#calendar-status').getByText(/development build/).waitFor();
  assert.equal(await page.locator('#calendar-connect').isDisabled(),false);assert.equal(await page.locator('#calendar-setup').getAttribute('open'),null);
  await page.locator('#calendar-close').click();await page.locator('#timer-tab').click();
  assert.equal(await page.locator('#timer-action').textContent(),'Stop and save');await page.locator('#toggle').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Saved'));
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(390,700));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await page.locator('#theme-toggle').isVisible(),true);
  const bounds=await page.locator('.workspace-nav').boundingBox();const mainBounds=await page.locator('#timer-view').boundingBox();assert.ok(mainBounds.y>=bounds.y+bounds.height-1);
  // Exercise native JSON import and real OS encryption with dummy credentials and a stubbed file picker.
  const fixtureCredentials=path.join(dataDir,'desktop-fixture.json');
  fs.writeFileSync(fixtureCredentials,JSON.stringify({installed:{client_id:'123-fixture.apps.googleusercontent.com',client_secret:'fixture-do-not-use'}}));
  await app.evaluate(({dialog},fixturePath)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[fixturePath]});},fixtureCredentials);
  await page.locator('#calendar-open').click();await page.locator('#calendar-setup summary').click();await page.locator('#calendar-configure').click();
  await page.waitForFunction(()=>document.querySelector('#calendar-status').textContent.includes('Ready to connect'));
  assert.equal(await page.locator('#calendar-connect').isDisabled(),false);
  assert.equal(fs.readFileSync(path.join(dataDir,'google-calendar.encrypted')).includes(Buffer.from('fixture-do-not-use')),false);
  await page.locator('#calendar-close').click();
  assert.deepEqual(errors,[]);await app.close();app=null;
  app=await launch();page=await app.firstWindow();await page.waitForSelector('html[data-theme=dark]');
  const reopenedBackground=await background();
  // Worktimer deliberately cache-busts the same image URL on each launch.
  assert.deepEqual({...reopenedBackground,image:reopenedBackground.image.replace(/\?v=\d+/, '')},{...original,image:original.image.replace(/\?v=\d+/, '')});
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir,'worktimer-data.json'))).sessions.length,1);
  await app.close();app=null;
  console.log('PASS: light/dark persistence and embedded synchronization, unchanged background image/filter/position, running timer continuity, calendar setup dialog, real OS encrypted credential storage and narrow layout. Isolated data and localhost fixture only.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(app)await app.close();server.close();});
