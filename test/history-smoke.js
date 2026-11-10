'use strict';
const { _electron } = require(process.env.WORKTIMER_PLAYWRIGHT || 'playwright-core');
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const dataDir=fs.mkdtempSync(path.join(require('os').tmpdir(),'worktimer-history-'));
fs.writeFileSync(path.join(dataDir,'worktimer-data.json'),JSON.stringify({days:{'2026-10-23':3417},background:null}));
const launch=()=>_electron.launch({executablePath:process.env.WORKTIMER_ELECTRON || require('electron'),args:[path.resolve(__dirname,'..')],env:{...process.env,WORKTIMER_DATA_DIR:dataDir}});
(async()=>{
 let app=await launch();try{
 let page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.waitForSelector('#period-total');await page.getByText('Month',{exact:true}).click();
 await page.waitForFunction(()=>document.getElementById('session-list').textContent.includes('Earlier daily total'));
 await page.locator('.session-row').getByText('Edit',{exact:true}).click();await page.locator('#legacy-minutes').fill('60');await page.getByText('Save changes',{exact:true}).click();
 assert.equal(await page.locator('#period-total').textContent(),'1h 0m');
 await page.getByText('Add session',{exact:true}).click();
 await page.locator('#session-start').fill('2026-10-23T21:00');await page.locator('#session-end').fill('2026-10-24T01:00');await page.locator('#session-note').fill('COMP109');await page.getByText('Save changes',{exact:true}).click();
 assert.equal(await page.locator('#period-total').textContent(),'5h 0m');
 await page.locator('.session-row').filter({hasText:'COMP109'}).getByText('Edit',{exact:true}).click();
 await page.locator('#session-end').fill('2026-10-23T20:00');await page.getByText('Save changes',{exact:true}).click();assert.match(await page.locator('#edit-error').textContent(),/Finish must/);
 await page.locator('#session-end').fill('2026-10-23T22:00');await page.getByText('Save changes',{exact:true}).click();assert.equal(await page.locator('#period-total').textContent(),'2h 0m');
 await page.locator('.session-row').filter({hasText:'COMP109'}).getByText('Delete',{exact:true}).click();await page.locator('#cancel-delete').click();assert.equal(await page.locator('#period-total').textContent(),'2h 0m');
 await page.locator('.session-row').filter({hasText:'COMP109'}).getByText('Delete',{exact:true}).click();await page.locator('#confirm-delete').click();assert.equal(await page.locator('#period-total').textContent(),'1h 0m');
 await page.locator('#toggle').click();await page.waitForTimeout(1200);await page.locator('#toggle').click();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Saved'));
 assert.equal(errors.length,0);await page.locator('.history-card').scrollIntoViewIfNeeded();await page.screenshot({path:path.resolve(__dirname,'../../history-preview.png'),fullPage:true});
 await app.close();app=await launch();page=await app.firstWindow();await page.waitForFunction(()=>document.getElementById('status')!==null && document.getElementById('clock').textContent!=='00:00');
 const saved=JSON.parse(fs.readFileSync(path.join(dataDir,'worktimer-data.json'),'utf8'));assert.equal(saved.sessions.length,1);assert.equal(saved.legacyDays['2026-10-23'],3600);assert.equal(saved.sessions[0].running,false);assert.ok(fs.existsSync(path.join(dataDir,'worktimer-data.json.v1-backup')));
 console.log('PASS: migration, legacy adjustment, overnight edit, invalid dates, delete/cancel, timer and restart persistence');
 } finally {await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
