'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  loadData: () => ipcRenderer.invoke('load-data'),
  saveRecords: (records) => ipcRenderer.invoke('save-records', records),
  blockComplete: (category) => ipcRenderer.invoke('block-complete', category),
  exportCsv: (content) => ipcRenderer.invoke('export-csv', content),
  chooseBackground: () => ipcRenderer.invoke('choose-background'),
  clearBackground: () => ipcRenderer.invoke('clear-background'),
  workspaceConfig: () => ipcRenderer.invoke('workspace-config'),
  ensureLedger: () => ipcRenderer.invoke('ensure-ledger'),
  reviewReminder: () => ipcRenderer.invoke('review-reminder'),
  loadPersonal: () => ipcRenderer.invoke('load-personal'),
  savePersonal: (value) => ipcRenderer.invoke('save-personal', value),
  studySyncStatus: () => ipcRenderer.invoke('study-sync-status'),
  retryStudySync: () => ipcRenderer.invoke('study-sync-retry'),
  onStudySync: callback => {const handler=(_event,state)=>callback(state);ipcRenderer.on('study-sync-state',handler);return ()=>ipcRenderer.removeListener('study-sync-state',handler);},
  calendar: {
    status: () => ipcRenderer.invoke('calendar-status'),
    configure: () => ipcRenderer.invoke('calendar-configure'),
    connect: () => ipcRenderer.invoke('calendar-connect'),
    cancel: () => ipcRenderer.invoke('calendar-cancel'),
    list: () => ipcRenderer.invoke('calendar-list'),
    select: (ids) => ipcRenderer.invoke('calendar-select', ids),
    sync: () => ipcRenderer.invoke('calendar-sync'),
    disconnect: () => ipcRenderer.invoke('calendar-disconnect'),
  },
  onWorkspaceView: (callback) => {
    const handler = (_event, view) => callback(view);
    ipcRenderer.on('workspace-view', handler);
    return () => ipcRenderer.removeListener('workspace-view', handler);
  },
});
