'use strict';
const {_electron}=require(process.env.WORKTIMER_PLAYWRIGHT || 'playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const directory=path.resolve(__dirname,'..'),dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'worktimer-personal-'));
const now=new Date();now.setHours(12,0,0,0);const stamp=now.getTime();
const {dateKey}=require('../src/timelogic');
const days={};for(let i=1;i<=4;i++){const date=new Date(stamp);date.setDate(date.getDate()-i);days[dateKey(date)]=3600;}
const records={version:2,days:{},legacyDays:days,background:'demo.svg',sessions:[{id:'demo-one',start:stamp-7200000,end:stamp-5400000,category:'university',note:'Demo · reading',running:false},{id:'demo-two',start:stamp-3600000,end:stamp-1800000,category:'university',note:'Demo · practice',running:false}],activeBlock:null,selectedCategory:'university'};
fs.writeFileSync(path.join(dataDir,'worktimer-data.json'),JSON.stringify(records));
fs.writeFileSync(path.join(dataDir,'demo.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="900"><defs><linearGradient id="g"><stop stop-color="#3c5369"/><stop offset="1" stop-color="#76637e"/></linearGradient></defs><rect width="1400" height="900" fill="url(#g)"/></svg>');
const launch=()=>_electron.launch({executablePath:process.env.WORKTIMER_ELECTRON || require('electron'),args:[directory],env:{...process.env,WORKTIMER_DATA_DIR:dataDir,WORKTIMER_LEDGER_AUTOSTART:'0'}});
let app;
(async()=>{
  app=await launch();let page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.waitForFunction(()=>document.getElementById('university-today').textContent.startsWith('60 /'));
  await page.evaluate(stamp=>{Date.now=()=>stamp;},stamp);
  await page.getByRole('button',{name:'Workspace settings',exact:true}).click();
  await page.locator('[name="university-name"]').fill('Research');await page.locator('[name="commercial-name"]').fill('Build');
  await page.locator('[name="university-minutes"]').fill('');await page.locator('[name="university-sessions"]').fill('2');
  await page.locator('[name="rewards-enabled"]').check();await page.getByRole('button',{name:'Save preferences',exact:true}).click();
  await page.waitForFunction(()=>!document.getElementById('personal-dialog').open);
  assert.equal(await page.locator('#daily-goal').isVisible(),false);assert.match(await page.locator('#goal-line').textContent(),/60 minutes completed today/);
  assert.equal(await page.locator('#session-goal-line').textContent(),'2 of 2 sessions completed today');assert.equal(await page.locator('#streak-title').textContent(),'5-day streak');
  assert.match(await page.locator('[data-category=university]').textContent(),/Research/);assert.equal(await page.locator('#session-category option[value=university]').textContent(),'Research');
  const background=await page.locator('#backdrop').evaluate(el=>({image:getComputedStyle(el).backgroundImage,filter:getComputedStyle(el).filter}));
  await page.locator('#task-new').fill('Finish the proof');await page.getByRole('button',{name:'Add note',exact:true}).click();
  await page.getByRole('button',{name:'Edit Finish the proof',exact:true}).click();await page.getByRole('textbox',{name:'Edit note',exact:true}).fill('Finish the AI proof');await page.getByRole('button',{name:'Save note',exact:true}).click();
  await page.getByRole('checkbox',{name:'Complete note: Finish the AI proof',exact:true}).click();
  await page.waitForFunction(()=>document.getElementById('notes-count').textContent==='All clear');
  assert.equal(await page.locator('#session-goal-line').textContent(),'2 of 2 sessions completed today','tasks never credit timer sessions');
  await page.locator('#tasks-completed-toggle').click();await page.getByRole('checkbox',{name:'Reopen note: Finish the AI proof',exact:true}).click();
  await page.getByRole('button',{name:'Delete Finish the AI proof',exact:true}).click();await page.getByRole('button',{name:'Undo',exact:true}).click();
  await page.getByRole('checkbox',{name:'Complete note: Finish the AI proof',exact:true}).waitFor();
  for(const [width,height] of [[1440,900],[1280,800],[1024,768],[390,900]]){
    await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(...size),[width,height]);await page.waitForFunction(expected=>Math.abs(innerWidth-expected)<25,width);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`no horizontal overflow at ${width}`);
  }
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1440,900));await page.waitForFunction(()=>innerWidth>1400);
  await page.getByRole('button',{name:'Switch to dark mode',exact:true}).click();
  assert.deepEqual(await page.locator('#backdrop').evaluate(el=>({image:getComputedStyle(el).backgroundImage,filter:getComputedStyle(el).filter})),background);
  if(process.env.WORKTIMER_PERSONAL_PREVIEW){
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));
    fs.writeFileSync(process.env.WORKTIMER_PERSONAL_PREVIEW,Buffer.from(png,'base64'));
  }
  assert.deepEqual(errors,[]);await app.close();app=null;
  const persisted=JSON.parse(fs.readFileSync(path.join(dataDir,'workspace-settings.json')));assert.equal(persisted.tasks[0].text,'Finish the AI proof');assert.equal(persisted.focuses.university.minutes,null);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir,'worktimer-data.json'))),records,'preferences and notes do not change timer records');
  app=await launch();page=await app.firstWindow();await page.getByRole('checkbox',{name:'Complete note: Finish the AI proof',exact:true}).waitFor();assert.match(await page.locator('[data-category=university]').textContent(),/Research/);
  console.log('PASS: renamed focuses, no time goal, session target, opt-in streak, literal task add/edit/complete/reopen/delete/undo, restart persistence, four viewport widths and unchanged background/history. Synthetic demo data only.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(app)await app.close();});
