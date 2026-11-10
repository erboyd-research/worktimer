'use strict';
const {_electron}=require(process.env.WORKTIMER_PLAYWRIGHT||'playwright-core');
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const dataDir=fs.mkdtempSync(path.join(require('os').tmpdir(),'worktimer-split-'));
const today=new Date();today.setHours(0,0,0,0);
// Use the previous completed month so all fixtures remain in the past.
const base=new Date(today.getFullYear(),today.getMonth()-1,15,9);
const session=(id,category,days,minutes)=>{const d=new Date(base);d.setDate(d.getDate()+days);return {id,category,start:+d,end:+d+minutes*60000,note:id,running:false};};
const sessions=[session('uni-day','university',0,40),session('commercial-day','commercial',0,25),session('uni-week','university',1,30),session('commercial-week','commercial',1,15),session('uni-month','university',-10,20),session('commercial-month','commercial',-10,10)];
fs.writeFileSync(path.join(dataDir,'worktimer-data.json'),JSON.stringify({version:2,days:{},legacyDays:{},sessions}));
(async()=>{
 const app=await _electron.launch({executablePath:process.env.WORKTIMER_ELECTRON,args:[path.resolve(__dirname,'..')],env:{...process.env,WORKTIMER_DATA_DIR:dataDir}});
 try {
  const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.waitForFunction(()=>document.querySelector('#period-total').textContent==='0m');
  // Select the fixture date through the existing calendar.
  await page.locator('#prev-month').click();
  const key=[base.getFullYear(),String(base.getMonth()+1).padStart(2,'0'),'15'].join('-');
  await page.locator(`.day-cell[aria-label^="${key}"]`).click();
  const totals=async(a,b)=>{assert.equal(await page.locator('#period-total').textContent(),a);assert.equal(await page.locator('#commercial-period-total').textContent(),b);};
  await totals('40m','25m');
  await page.locator('[data-category=commercial]').click();await totals('40m','25m');
  assert.equal(await page.locator('#history-detail-label').textContent(),'University sessions');
  await page.locator('[data-category=university]').click();
  await page.locator('[data-history-category=commercial]').click();
  assert.equal(await page.locator('[data-category=university]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('.session-row strong').textContent(),'commercial-day · 25m');
  await page.locator('#add-session').click();assert.equal(await page.locator('#session-category').inputValue(),'commercial');await page.locator('#cancel-edit').click();
  await page.locator('[data-mode=week]').click();await totals('1h 10m','40m');
  await page.locator('[data-mode=month]').click();await totals('1h 30m','50m');
  await page.locator('.session-row').filter({hasText:'commercial-day'}).getByText('Edit',{exact:true}).click();
  await page.locator('#session-category').selectOption('university');await page.locator('#session-form button[type=submit]').click();
  await totals('1h 55m','25m');
  await page.locator('[data-history-category=university]').click();
  await page.locator('.session-row').filter({hasText:'commercial-day'}).getByText('Delete',{exact:true}).click();await page.locator('#confirm-delete').click();await totals('1h 30m','25m');
  for(const width of [360,480,1100]) {
   await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setSize(width,900),width);
   await page.locator('.history-card').scrollIntoViewIfNeeded();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   for(const category of ['university','commercial']) assert.equal(await page.locator(`[data-history-category=${category}]`).isVisible(),true);
  }
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(480,900));
  await page.locator('.history-card').scrollIntoViewIfNeeded();await page.waitForTimeout(300);
  const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));
  fs.writeFileSync(path.resolve(__dirname,'../../..','outputs','Worktimer-split-history.png'),Buffer.from(png,'base64'));
  assert.deepEqual(errors,[]);
  console.log('PASS: both totals for day/week/month; timer-independent history tabs; category edits/deletion; manual session category; 360/480/1100px layouts.');
 }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
