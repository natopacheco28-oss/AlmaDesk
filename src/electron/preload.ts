import { contextBridge, ipcRenderer } from 'electron';

import type { AlmaApi } from '../shared/api.js';

const api: AlmaApi = {
  status: () => ipcRenderer.invoke('auth:status'),
  setup: input => ipcRenderer.invoke('auth:setup', input),
  login: input => ipcRenderer.invoke('auth:login', input),
  logout: () => ipcRenderer.invoke('auth:logout'),
  recovery: input => ipcRenderer.invoke('auth:recovery', input),
  changePassword: input => ipcRenderer.invoke('auth:change-password', input),
  dashboard: () => ipcRenderer.invoke('dashboard:get'),
  patients: {
    list: () => ipcRenderer.invoke('patients:list'),
    get: id => ipcRenderer.invoke('patients:get', { id }),
    save: input => ipcRenderer.invoke('patients:save', input),
    setActive: input => ipcRenderer.invoke('patients:set-active', input),
    history: id => ipcRenderer.invoke('patients:history', { id })
  },
  appointments: {
    list: (from, to) => ipcRenderer.invoke('appointments:list', { from, to }),
    save: input => ipcRenderer.invoke('appointments:save', input),
    setStatus: input => ipcRenderer.invoke('appointments:set-status', input)
  },
  notes: {
    list: patientId => ipcRenderer.invoke('notes:list', { patientId }),
    save: input => ipcRenderer.invoke('notes:save', input)
  },
  payments: {
    list: patientId => ipcRenderer.invoke('payments:list', { patientId }),
    save: input => ipcRenderer.invoke('payments:save', input)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    save: input => ipcRenderer.invoke('settings:save', input)
  },
  users: {
    list: () => ipcRenderer.invoke('users:list'),
    create: input => ipcRenderer.invoke('users:create', input),
    setActive: input => ipcRenderer.invoke('users:set-active', input),
    recoveryCode: id => ipcRenderer.invoke('users:recovery-code', { id })
  },
  audit: {
    list: () => ipcRenderer.invoke('audit:list')
  },
  backup: {
    export: passphrase => ipcRenderer.invoke('backup:export', passphrase),
    import: passphrase => ipcRenderer.invoke('backup:import', passphrase)
  },
  whatsapp: (phone, message) => ipcRenderer.invoke('whatsapp:open', { phone, message })
};

contextBridge.exposeInMainWorld('alma', api);
