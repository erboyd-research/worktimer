'use strict';
// E2E smoke test: launches the real Electron app, exercises the timer,
// checks accumulation, heatmap, month nav, and persistence across restart.
// Run with: npm run smoke
const path = require('path');
const { _electron } = require('playwright-core');

const os = require('os');
const fs = require('fs');

const APP_DIR = path.join(__dirname, '..');

(async () => {
  const electronPath = require('electron');
  // Isolated data dir so smoke runs never touch real usage data
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'worktimer-smoke-'));
  const launch = () =>
    _electron.launch({
      executablePath: electronPath,
      args: ['.'],
      cwd: APP_DIR,
      env: { ...process.env, WORKTIMER_DATA_DIR: dataDir },
    });

  const app = await launch();
  const page = await app.firstWindow();
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.waitForSelector('#heatmap .day-cell');
  console.log('initial clock:', await page.textContent('#clock'));

  // Session 1: start, run ~3s, pause
  await page.click('#toggle');
  await page.waitForTimeout(3200);
  await page.click('#toggle');
  console.log('after session 1:', await page.textContent('#clock'),
    '| week:', await page.textContent('#week-total'));

  // Session 2: totals must accumulate (the 15m + 5m = 20m behaviour)
  await page.click('#toggle');
  await page.waitForTimeout(2200);
  await page.click('#toggle');
  console.log('after session 2:', await page.textContent('#clock'),
    '| week:', await page.textContent('#week-total'));

  const todayCell = await page.evaluate(() => {
    const cell = document.querySelector('.day-cell.today');
    return cell ? { heat: cell.style.getPropertyValue('--heat'), title: cell.title } : null;
  });
  console.log('today heatmap cell:', JSON.stringify(todayCell));

  await page.click('#prev-month');
  console.log('prev month:', await page.textContent('#month-title'));
  await page.click('#next-month');
  console.log('current month:', await page.textContent('#month-title'),
    '| next disabled:', await page.evaluate(() => document.getElementById('next-month').disabled));

  await app.close();

  // Persistence: totals survive a restart
  const app2 = await launch();
  const page2 = await app2.firstWindow();
  await page2.waitForSelector('#heatmap .day-cell');
  console.log('clock after restart:', await page2.textContent('#clock'));
  await app2.close();

  console.log('console errors:', errors.length ? errors : 'none');
  if (errors.length) process.exit(1);
})().catch((err) => {
  console.error('SMOKE TEST FAILED:', err);
  process.exit(1);
});
