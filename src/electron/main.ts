import { app, BrowserWindow, dialog } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { closeDatabase, configureDatabase, getDb } from './db/database.js';
import { clearSessionsForWebContents, registerIpcHandlers } from './ipc.js';
import { assertFieldEncryptionAvailable } from './security/field-crypto.js';
import { encryptLegacyClinicalFields } from './services/repository.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
let win: BrowserWindow | null = null;

registerIpcHandlers();

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1050,
    minHeight: 700,
    backgroundColor: '#F5F8F7',
    show: false,
    webPreferences: {
      preload: path.join(dirname, '../preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  win.once('ready-to-show', () => win?.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    const current = win?.webContents.getURL();
    const devServer = process.env.VITE_DEV_SERVER_URL;
    const isAppFile = url.startsWith('file://') && url.endsWith('/dist/index.html');
    const allowed = url === current || url === devServer || isAppFile;
    if (!allowed) event.preventDefault();
  });
  const webContentsId = win.webContents.id;
  win.on('closed', () => {
    clearSessionsForWebContents(webContentsId);
    win = null;
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    void win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void win.loadFile(path.join(dirname, '../../dist/index.html'));
  }
}

app.whenReady().then(() => {
  configureDatabase(path.join(app.getPath('userData'), 'almadesk.sqlite'));
  getDb();

  try {
    assertFieldEncryptionAvailable();
    encryptLegacyClinicalFields();
  } catch (error) {
    dialog.showErrorBox(
      'Cifrado del sistema no disponible',
      error instanceof Error ? error.message : 'Configura el llavero del sistema operativo.'
    );
  }

  createWindow();
}).catch(error => {
  dialog.showErrorBox('No fue posible iniciar AlmaDesk', error instanceof Error ? error.message : String(error));
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (win && !win.webContents.isDestroyed()) {
    clearSessionsForWebContents(win.webContents.id);
  }
  closeDatabase();
});
