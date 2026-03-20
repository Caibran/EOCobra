/**
 * EOCobra Dashboard — Electron Main Process
 * Launches the game server as a child process and manages IPC.
 */

import { app, BrowserWindow, ipcMain } from 'electron';
import { spawn, ChildProcess } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import Database from 'better-sqlite3';

const COBRA_ROOT = path.resolve(__dirname, '..', '..');
const SERVER_ENTRY = path.join(COBRA_ROOT, 'dist', 'server.js');

let mainWindow: BrowserWindow | null = null;
let serverProcess: ChildProcess | null = null;
let serverRunning = false;

// ─── Window ─────────────────────────────────────────────────────────────────

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'EOCobra Dashboard',
    backgroundColor: '#0a0e14',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  mainWindow.setMenuBarVisibility(false);

  mainWindow.on('closed', () => {
    mainWindow = null;
    stopServer();
  });
}

app.whenReady().then(() => {
  createWindow();
  startServer();
});

app.on('window-all-closed', () => {
  stopServer();
  app.quit();
});

// ─── Server Process ─────────────────────────────────────────────────────────

function startServer() {
  if (serverProcess) return;

  serverProcess = spawn('node', [SERVER_ENTRY], {
    cwd: COBRA_ROOT,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  serverRunning = true;
  sendToRenderer('server:status', { running: true });

  serverProcess.stdout?.on('data', (data: Buffer) => {
    const text = data.toString();
    sendToRenderer('server:stdout', text);
  });

  serverProcess.stderr?.on('data', (data: Buffer) => {
    const text = data.toString();
    sendToRenderer('server:stderr', text);
  });

  serverProcess.on('close', (code) => {
    serverRunning = false;
    serverProcess = null;
    sendToRenderer('server:status', { running: false, code });
  });
}

function stopServer() {
  if (!serverProcess) return;
  serverProcess.kill('SIGINT');
  serverProcess = null;
  serverRunning = false;
  sendToRenderer('server:status', { running: false, code: 0 });
}

function sendToRenderer(channel: string, data: any) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

// ─── IPC Handlers ───────────────────────────────────────────────────────────

// Server control
ipcMain.handle('server:start', () => { startServer(); return true; });
ipcMain.handle('server:stop', () => { stopServer(); return true; });
ipcMain.handle('server:restart', () => {
  stopServer();
  setTimeout(() => startServer(), 1000);
  return true;
});
ipcMain.handle('server:isRunning', () => serverRunning);

// Write to server stdin (sends commands/messages to the game server)
ipcMain.handle('server:stdin', (_e, text: string) => {
  if (serverProcess && serverProcess.stdin && !serverProcess.stdin.destroyed) {
    serverProcess.stdin.write(text + '\n');
    return true;
  }
  return false;
});

// Config files
ipcMain.handle('config:list', () => {
  const dir = path.join(COBRA_ROOT, 'config');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
});

ipcMain.handle('config:read', (_e, file: string) => {
  const fp = path.join(COBRA_ROOT, 'config', file);
  if (!fp.startsWith(path.join(COBRA_ROOT, 'config'))) return null;
  if (!fs.existsSync(fp)) return null;
  return fs.readFileSync(fp, 'utf-8');
});

ipcMain.handle('config:write', (_e, file: string, content: string) => {
  const fp = path.join(COBRA_ROOT, 'config', file);
  if (!fp.startsWith(path.join(COBRA_ROOT, 'config'))) return false;
  fs.writeFileSync(fp, content, 'utf-8');
  return true;
});

// Database
ipcMain.handle('db:tables', () => {
  const dbPath = getDbPath();
  if (!dbPath) return [];
  const db = new Database(dbPath, { readonly: true });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as any[];
  const result = tables.map((t: any) => {
    const count = (db.prepare(`SELECT COUNT(*) as cnt FROM "${t.name}"`).get() as any).cnt;
    const info = db.prepare(`PRAGMA table_info("${t.name}")`).all() as any[];
    return {
      name: t.name,
      count,
      columns: info.map((c: any) => ({ name: c.name, type: c.type, pk: c.pk })),
    };
  });
  db.close();
  return result;
});

ipcMain.handle('db:rows', (_e, table: string, page = 0, limit = 50) => {
  const dbPath = getDbPath();
  if (!dbPath) return { rows: [], total: 0 };
  const db = new Database(dbPath, { readonly: true });
  try {
    const rows = db.prepare(`SELECT * FROM "${table}" LIMIT ? OFFSET ?`).all(limit, page * limit);
    const total = (db.prepare(`SELECT COUNT(*) as cnt FROM "${table}"`).get() as any).cnt;
    db.close();
    return { rows, total, page, limit };
  } catch (e: any) {
    db.close();
    return { error: e.message };
  }
});

ipcMain.handle('db:query', (_e, sql: string) => {
  const dbPath = getDbPath();
  if (!dbPath) return { error: 'No database' };
  const db = new Database(dbPath, { readonly: true });
  try {
    const rows = db.prepare(sql).all();
    db.close();
    return { rows };
  } catch (e: any) {
    db.close();
    return { error: e.message };
  }
});

// File system
ipcMain.handle('fs:list', (_e, relPath: string) => {
  const full = path.resolve(COBRA_ROOT, relPath || '.');
  if (!full.startsWith(COBRA_ROOT)) return [];
  if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) return [];
  return fs.readdirSync(full, { withFileTypes: true })
    .filter(e => !e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'dist')
    .map(e => ({
      name: e.name,
      path: path.relative(COBRA_ROOT, path.join(full, e.name)),
      isDir: e.isDirectory(),
      size: e.isFile() ? fs.statSync(path.join(full, e.name)).size : 0,
    }))
    .sort((a, b) => (a.isDir === b.isDir) ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1);
});

ipcMain.handle('fs:read', (_e, relPath: string) => {
  const full = path.resolve(COBRA_ROOT, relPath);
  if (!full.startsWith(COBRA_ROOT)) return null;
  if (!fs.existsSync(full)) return null;
  if (fs.statSync(full).size > 500000) return '(file too large)';
  return fs.readFileSync(full, 'utf-8');
});

ipcMain.handle('fs:write', (_e, relPath: string, content: string) => {
  const full = path.resolve(COBRA_ROOT, relPath);
  if (!full.startsWith(COBRA_ROOT)) return false;
  fs.writeFileSync(full, content, 'utf-8');
  return true;
});

// Helper
function getDbPath(): string | null {
  try {
    const configPath = path.join(COBRA_ROOT, 'config', 'config.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    return path.resolve(COBRA_ROOT, config.database.path);
  } catch {
    return null;
  }
}
