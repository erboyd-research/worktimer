'use strict';

const { app, BrowserWindow, ipcMain, dialog, Notification, shell, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

const sessionsLogic = require('./src/sessions');
const blocksLogic = require('./src/blocks');
const ledger = require('./src/ledger');
const reviewPolicy = require('./src/review-reminders');
const personalLogic = require('./src/personal');
const studyTime=require('./src/study-time');
const studySync=require('./src/study-sync');
const { GoogleCalendar } = require('./src/google-calendar');
const DATA_FILE = 'worktimer-data.json';
const BG_PREFIX = 'background';

// Lets tests run against an isolated data directory
if (process.env.WORKTIMER_DATA_DIR) {
  app.setPath('userData', process.env.WORKTIMER_DATA_DIR);
}

// Focus the existing timer instead of opening another copy with competing records.
const ownsInstance = app.requestSingleInstanceLock();
let mainWindow = null;
let workspaceView = ledger.requestedView(process.argv) || 'timer';
let startingLedger = null;
if (!ownsInstance) app.quit();
app.on('second-instance', (_event, argv) => {
  const target = ledger.requestedView(argv);
  if (target) workspaceView = target;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show(); mainWindow.focus();
  const send = () => mainWindow.webContents.send('workspace-view', workspaceView);
  if (mainWindow.webContents.isLoadingMainFrame()) mainWindow.webContents.once('did-finish-load', send);
  else send();
});

function dataPath() {
  return path.join(app.getPath('userData'), DATA_FILE);
}

function loadData() {
  const file = dataPath();
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const data = JSON.parse(raw);
    if (typeof data !== 'object' || data === null || typeof data.days !== 'object') {
      throw new Error('unexpected shape');
    }
    return data;
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('Data file unreadable, starting fresh:', err.message);
      try { fs.copyFileSync(file, file + '.bak'); } catch {}
    }
    return { days: {}, background: null };
  }
}

function saveData(next) {
  const file = dataPath();
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
  fs.writeFileSync(file + '.tmp', JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(file + '.tmp', file);
}

let data = null;

function backgroundUrl() {
  if (!data.background) return null;
  const file = path.join(app.getPath('userData'), data.background);
  if (!fs.existsSync(file)) return null;
  // Cache-bust so a replaced background reloads
  return `file:///${file.replace(/\\/g, '/')}?v=${Date.now()}`;
}

function createWindow() {
  const win = new BrowserWindow({
    show: !process.env.WORKTIMER_DATA_DIR,
    width: 480,
    height: 900,
    minWidth: 360,
    minHeight: 560,
    title: 'Worktimer',
    autoHideMenuBar: true,
    backgroundColor: '#faf7f2',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  if (!process.env.WORKTIMER_DATA_DIR) win.maximize();
  win.on('close', (event) => {
    if (!data || !data.sessions) return;
    const next = JSON.parse(JSON.stringify(data));
    let changed = false;
    for (const s of next.sessions) if (s.running) {
      s.end = Math.max(s.start, Date.now()); s.running = false; changed = true;
    }
    if (next.activeBlock && next.activeBlock.status === 'running') {
      next.activeBlock = blocksLogic.settle(next.activeBlock); changed = true;
    }
    if (changed) {
      next.days = sessionsLogic.daysFor(next);
      try { saveData(next); data = next; }
      catch (err) { event.preventDefault(); dialog.showErrorBox('Could not save timer', err.message + '\nThe window remains open so you can retry.'); }
    }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('closed', () => { if (mainWindow === win) mainWindow = null; });
  return win;
}

if (ownsInstance) app.whenReady().then(() => {
  data = loadData();

  const credentialsFile = [path.join(process.resourcesPath,'google-oauth.json'),path.join(__dirname,'resources','google-oauth.json')].find(file => fs.existsSync(file));
  let applicationCredentials;
  if (credentialsFile) {
    try { applicationCredentials=JSON.parse(fs.readFileSync(credentialsFile,'utf8')); }
    catch { dialog.showErrorBox('Google Calendar setup','The application’s Google OAuth configuration is invalid. Calendar sign-in will be unavailable.'); }
  }
  let google;
  try { google=new GoogleCalendar({ directory:app.getPath('userData'), safeStorage, applicationCredentials, openExternal:url => shell.openExternal(url) }); }
  catch { google=new GoogleCalendar({ directory:app.getPath('userData'), safeStorage, openExternal:url => shell.openExternal(url) }); }
  app.on('before-quit', () => google.cancel());
  const calendarHandler = (name, action) => ipcMain.handle(name, async (event, argument) => {
    if (!mainWindow || event.senderFrame !== mainWindow.webContents.mainFrame) return {ok:false,error:'Calendar controls are available only in Worktimer.'};
    try { return {ok:true,...await action(argument)}; }
    catch (error) { return {ok:false,error:error.message}; }
  });
  const personalFile=path.join(app.getPath('userData'),'workspace-settings.json');
  const readPersonal=()=>fs.existsSync(personalFile)?personalLogic.validate(JSON.parse(fs.readFileSync(personalFile,'utf8'))):personalLogic.defaults();
  let syncRequested=false,syncPromise=null,lastStudyPayload=null;
  let syncStatus={state:'pending',lastSync:null};
  const publishSync=()=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('study-sync-state',syncStatus);};
  function requestStudySync(){
    syncRequested=true;
    if(!syncPromise)syncPromise=(async()=>{
      while(syncRequested){
        syncRequested=false;const days=studyTime.project(data,readPersonal()),payload=JSON.stringify(days);
        if(payload===lastStudyPayload)continue;
        syncStatus={...syncStatus,state:'syncing'};publishSync();
        const ready=await ensureLocalLedger();if(!ready.ok)throw new Error('Study is unavailable.');
        await studySync.writeSnapshot(ledger.ledgerConfig(),days);
        lastStudyPayload=payload;syncStatus={state:'synced',lastSync:new Date().toISOString()};publishSync();
      }
    })().catch(()=>{syncStatus={...syncStatus,state:'error'};publishSync();}).finally(()=>{syncPromise=null;if(syncRequested)requestStudySync();});
    return syncPromise;
  }
  calendarHandler('study-sync-status',()=>syncStatus);
  calendarHandler('study-sync-retry',async()=>{lastStudyPayload=null;await requestStudySync();return syncStatus;});
  calendarHandler('load-personal',()=>({data:readPersonal()}));
  calendarHandler('save-personal',value=>{
    readPersonal(); // Refuse to overwrite unreadable existing notes/settings.
    const next=personalLogic.validate(value);
    fs.writeFileSync(personalFile+'.tmp',JSON.stringify(next,null,2),'utf8');fs.renameSync(personalFile+'.tmp',personalFile);
    requestStudySync();
    return {data:next};
  });
  calendarHandler('calendar-status', () => google.status());
  calendarHandler('calendar-configure', async () => {
    const result = await dialog.showOpenDialog(mainWindow,{title:'Choose Google Desktop OAuth JSON',filters:[{name:'Google desktop credentials',extensions:['json']}],properties:['openFile']});
    if (result.canceled) return {canceled:true,...google.status()};
    const file = result.filePaths[0];
    if (fs.statSync(file).size > 32768) throw new Error('Choose the small Desktop OAuth credentials JSON from Google Cloud.');
    let json;
    try { json = JSON.parse(fs.readFileSync(file,'utf8')); } catch { throw new Error('That file is not valid Google Desktop OAuth JSON.'); }
    return google.configure(json);
  });
  calendarHandler('calendar-connect', () => google.connect());
  calendarHandler('calendar-cancel', () => {google.cancel(); return {};});
  calendarHandler('calendar-list', () => google.updateCalendars());
  calendarHandler('calendar-select', ids => google.select(ids));
  calendarHandler('calendar-sync', () => google.sync(async events => {
    const config = ledger.ledgerConfig();
    const ready = await ledger.ensureLedger(config);
    if (!ready.ok) throw new Error(ready.error);
    const content = JSON.stringify(events);
    if (Buffer.byteLength(content,'utf8') > 2*1024*1024) throw new Error('These calendars exceed the ledger import limit. Choose fewer calendars and sync again.');
    const response = await fetch(new URL('/api/import',config.url),{method:'POST',headers:{'Content-Type':'application/json',Origin:new URL(config.url).origin},body:JSON.stringify({filename:'google-calendar.json',content}),signal:AbortSignal.timeout(20000),redirect:'error'});
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || 'Calendar events could not be imported into Study Ledger.');
  }));
  calendarHandler('calendar-disconnect', () => google.disconnect());

  ipcMain.handle('workspace-config', () => ({ view: workspaceView }));
  async function ensureLocalLedger() {
    if (!startingLedger) {
      startingLedger = Promise.resolve().then(() => ledger.ensureLedger(ledger.ledgerConfig())).catch(error => ({ ok: false, error: error.message }));
    }
    try { return await startingLedger; }
    finally { startingLedger = null; }
  }
  ipcMain.handle('ensure-ledger', ensureLocalLedger);
  ipcMain.handle('review-reminder', async (event) => {
    if(!mainWindow||event.senderFrame!==mainWindow.webContents.mainFrame)return {ok:false};
    if(!mainWindow.isVisible()||!mainWindow.isFocused())return {ok:true,deferred:true};
    try {
      const file=path.join(app.getPath('userData'),'review-reminders.json');
      const readState=()=>fs.existsSync(file)?reviewPolicy.validateState(JSON.parse(fs.readFileSync(file,'utf8'))):reviewPolicy.emptyState();
      let history=readState();
      if(history.lastShownOn&&history.lastShownOn>=reviewPolicy.dayKey())return {ok:true,reminder:null,checkedOn:reviewPolicy.dayKey()};
      const ready=await ensureLocalLedger();
      if(!ready.ok)return {ok:false};
      const response=await fetch(new URL('/api/state',ready.url),{signal:AbortSignal.timeout(5000),redirect:'error'});
      if(!response.ok)return {ok:false};
      const body=await response.text();if(Buffer.byteLength(body)>8*1024*1024)return {ok:false};
      const state=JSON.parse(body);if(!Array.isArray(state.events))return {ok:false};
      // A hidden/minimized app never consumes an alert or displays a desktop notification.
      if(!mainWindow.isVisible()||!mainWindow.isFocused())return {ok:true,deferred:true};
      history=readState();const now=Date.now();const reminder=reviewPolicy.choose(state.events,history,now);
      if(reminder){
        fs.writeFileSync(file+'.tmp',JSON.stringify(reviewPolicy.recordShown(history,reminder.day,now),null,2),'utf8');
        fs.renameSync(file+'.tmp',file);
      }
      return {ok:true,reminder,checkedOn:reviewPolicy.dayKey(now)};
    } catch {return {ok:false};}
  });

  ipcMain.handle('load-data', () => ({
    ...sessionsLogic.migrate(data), backgroundUrl: backgroundUrl(),
  }));

  ipcMain.handle('save-records', (_event, records) => {
    try {
      if (!records || records.version !== 2 || !Array.isArray(records.sessions) ||
          !records.sessions.every(sessionsLogic.validSession) ||
          !blocksLogic.validBlock(records.activeBlock) ||
          !records.legacyDays || !Object.entries(records.legacyDays).every(([k,v]) =>
            /^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(v) && v >= 0)) throw new Error('Invalid session data');
      const next = { ...data, ...records, days: sessionsLogic.daysFor(records) };
      // Keep the first pre-upgrade file as a permanent migration backup.
      if (data.version !== 2 && fs.existsSync(dataPath()) && !fs.existsSync(dataPath() + '.v1-backup')) {
        fs.copyFileSync(dataPath(), dataPath() + '.v1-backup');
      }
      saveData(next);
      data = next;
      requestStudySync();
      return { ok: true };
    } catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('block-complete', (event, category) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isFocused()) win.flashFrame(true);
    if (!process.env.WORKTIMER_DATA_DIR) {
      shell.beep();
      let name=category === 'commercial' ? 'Commercial' : 'University';try{name=readPersonal().focuses[category].name;}catch{}
      if (Notification.isSupported()) new Notification({ title: 'Focus block complete', body: name + ' block finished. Confirm your work in Worktimer to count it.' }).show();
    }
  });

  ipcMain.handle('export-csv', async (event, content) => {
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Export study sessions', defaultPath: 'worktimer-sessions.csv',
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (result.canceled) return { canceled: true };
    try { fs.writeFileSync(result.filePath, content, 'utf8'); return { ok: true }; }
    catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('choose-background', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(win, {
      title: 'Choose a background image',
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const source = result.filePaths[0];
    const ext = path.extname(source).toLowerCase();
    const destName = BG_PREFIX + ext;
    const dest = path.join(app.getPath('userData'), destName);
    try {
      // Remove any previous background with a different extension
      if (data.background && data.background !== destName) {
        try { fs.unlinkSync(path.join(app.getPath('userData'), data.background)); } catch {}
      }
      fs.copyFileSync(source, dest);
      data.background = destName;
      saveData(data);
      return backgroundUrl();
    } catch (err) {
      console.error('Failed to set background:', err.message);
      return null;
    }
  });

  ipcMain.handle('clear-background', () => {
    if (data.background) {
      try { fs.unlinkSync(path.join(app.getPath('userData'), data.background)); } catch {}
      data.background = null;
      saveData(data);
    }
  });

  mainWindow = createWindow();
  requestStudySync();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
