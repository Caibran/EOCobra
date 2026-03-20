/**
 * Preload — exposes safe IPC bridge to renderer via contextBridge.
 */

import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
    // Server
    serverStart: () => ipcRenderer.invoke('server:start'),
    serverStop: () => ipcRenderer.invoke('server:stop'),
    serverRestart: () => ipcRenderer.invoke('server:restart'),
    serverIsRunning: () => ipcRenderer.invoke('server:isRunning'),
    serverStdin: (text: string) => ipcRenderer.invoke('server:stdin', text),

    // Real-time events from main
    onStdout: (cb: (text: string) => void) => {
        ipcRenderer.on('server:stdout', (_e, text) => cb(text));
    },
    onStderr: (cb: (text: string) => void) => {
        ipcRenderer.on('server:stderr', (_e, text) => cb(text));
    },
    onServerStatus: (cb: (status: any) => void) => {
        ipcRenderer.on('server:status', (_e, status) => cb(status));
    },

    // Config
    configList: () => ipcRenderer.invoke('config:list'),
    configRead: (file: string) => ipcRenderer.invoke('config:read', file),
    configWrite: (file: string, content: string) => ipcRenderer.invoke('config:write', file, content),

    // Database
    dbTables: () => ipcRenderer.invoke('db:tables'),
    dbRows: (table: string, page?: number, limit?: number) => ipcRenderer.invoke('db:rows', table, page, limit),
    dbQuery: (sql: string) => ipcRenderer.invoke('db:query', sql),

    // File system
    fsList: (dir: string) => ipcRenderer.invoke('fs:list', dir),
    fsRead: (path: string) => ipcRenderer.invoke('fs:read', path),
    fsWrite: (path: string, content: string) => ipcRenderer.invoke('fs:write', path, content),
});
