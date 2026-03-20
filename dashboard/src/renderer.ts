/**
 * EOCobra Dashboard — Renderer
 * All UI logic for the 5 tab panels.
 */

declare const api: {
    serverStart(): Promise<boolean>;
    serverStop(): Promise<boolean>;
    serverRestart(): Promise<boolean>;
    serverIsRunning(): Promise<boolean>;
    serverStdin(text: string): Promise<boolean>;
    onStdout(cb: (text: string) => void): void;
    onStderr(cb: (text: string) => void): void;
    onServerStatus(cb: (status: { running: boolean; code?: number }) => void): void;

    configList(): Promise<string[]>;
    configRead(file: string): Promise<string | null>;
    configWrite(file: string, content: string): Promise<boolean>;

    dbTables(): Promise<{ name: string; count: number; columns: { name: string; type: string; pk: number }[] }[]>;
    dbRows(table: string, page?: number, limit?: number): Promise<{ rows?: any[]; total?: number; page?: number; error?: string }>;
    dbQuery(sql: string): Promise<{ rows?: any[]; error?: string }>;

    fsList(dir: string): Promise<{ name: string; path: string; isDir: boolean; size: number }[]>;
    fsRead(path: string): Promise<string | null>;
    fsWrite(path: string, content: string): Promise<boolean>;
};

// ─── Tab Navigation ──────────────────────────────────────────────────────────

const navBtns = document.querySelectorAll<HTMLButtonElement>('.nav-btn');
const panels = document.querySelectorAll<HTMLDivElement>('.tab-panel');

navBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        const tab = btn.dataset.tab!;
        navBtns.forEach(b => b.classList.toggle('active', b === btn));
        panels.forEach(p => p.classList.toggle('active', p.id === `tab-${tab}`));

        // Trigger data load on first visit
        if (tab === 'config' && !configLoaded) loadConfigs();
        if (tab === 'database' && !dbLoaded) loadDbTables();
        if (tab === 'files' && !filesLoaded) loadDir('.');
    });
});

// ─── Console ─────────────────────────────────────────────────────────────────

const consoleOutput = document.getElementById('console-output')!;
const consoleInput = document.getElementById('console-input') as HTMLInputElement;
const btnStart = document.getElementById('btn-start')!;
const btnRestart = document.getElementById('btn-restart')!;
const btnStop = document.getElementById('btn-stop')!;
const btnSend = document.getElementById('btn-send')!;
const statusDot = document.getElementById('status-dot')!;
const statusLabel = document.getElementById('status-label')!;
const statusUptime = document.getElementById('status-uptime')!;

let startTime = Date.now();

// ── ANSI → HTML ──────────────────────────────────────────────────────────────

const ANSI_MAP: Record<string, string> = {
    '0': '</span>',            // reset
    '1': '<span class="ansi-bold">',
    '2': '<span class="ansi-dim">',
    '22': '</span>',            // dim off
    '30': '<span class="ansi-black">',
    '31': '<span class="ansi-red">',
    '32': '<span class="ansi-green">',
    '33': '<span class="ansi-yellow">',
    '34': '<span class="ansi-blue">',
    '35': '<span class="ansi-magenta">',
    '36': '<span class="ansi-cyan">',
    '37': '<span class="ansi-white">',
    '90': '<span class="ansi-dim">',
};

function ansiToHtml(text: string): string {
    // Replace ANSI escape sequences with HTML spans
    let html = escapeHtml(text);

    // Match ESC[ ... m patterns (already escaped, so \x1b becomes the escaped version)
    // Since we escape first, we need to work with raw text instead:
    // Re-do: work with raw text, convert ANSI, then escape non-tag parts
    return ansiToHtmlRaw(text);
}

function ansiToHtmlRaw(text: string): string {
    let result = '';
    let i = 0;
    let openSpans = 0;

    while (i < text.length) {
        // Check for ESC character (0x1b)
        if (text.charCodeAt(i) === 0x1b && text[i + 1] === '[') {
            // Find the 'm' that ends the sequence
            let j = i + 2;
            while (j < text.length && text[j] !== 'm') j++;
            if (j < text.length) {
                const codes = text.substring(i + 2, j).split(';');
                for (const code of codes) {
                    if (code === '0') {
                        // Reset — close all open spans
                        while (openSpans > 0) { result += '</span>'; openSpans--; }
                    } else if (ANSI_MAP[code]) {
                        result += ANSI_MAP[code];
                        if (!ANSI_MAP[code].startsWith('</')) openSpans++;
                    }
                }
                i = j + 1;
                continue;
            }
        }
        // Escape HTML characters
        const ch = text[i];
        if (ch === '<') result += '&lt;';
        else if (ch === '>') result += '&gt;';
        else if (ch === '&') result += '&amp;';
        else result += ch;
        i++;
    }

    // Close any remaining open spans
    while (openSpans > 0) { result += '</span>'; openSpans--; }
    return result;
}

function stripAnsi(text: string): string {
    return text.replace(/\x1b\[[0-9;]*m/g, '');
}

function categorize(text: string): string {
    const clean = stripAnsi(text).toLowerCase();
    if (clean.includes('[error]') || clean.includes('error:')) return 'log-error';
    if (clean.includes('[warn]') || clean.includes('warning')) return 'log-warn';
    if (clean.includes('[chat]')) return 'log-chat';
    if (clean.includes('[cmd]') || clean.includes('[command]') || clean.includes('[admin]')) return 'log-command';
    if (clean.includes('connect') || clean.includes('disconnect') || clean.includes('[net]')) return 'log-net';
    return 'log-info';
}

function appendLog(text: string, defaultCls = 'log-info') {
    const lines = text.split('\n');
    for (const line of lines) {
        if (!line.trim()) continue;
        const div = document.createElement('div');
        const time = new Date();
        const ts = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}:${String(time.getSeconds()).padStart(2, '0')}`;

        const cat = defaultCls === 'log-error' ? 'log-error' : categorize(line);
        const htmlContent = ansiToHtmlRaw(line);

        div.innerHTML = `<span class="log-time">${ts}</span> ${htmlContent}`;
        div.classList.add('log-line', cat);
        consoleOutput.appendChild(div);

        // Also add to categorized logs
        addLogEntry(stripAnsi(line), cat, ts);

        // ── Detect server online/offline from output ──
        const clean = stripAnsi(line);
        if (clean.includes('Listening on')) {
            setServerOnline(true);
        }
    }

    // Cap the console to 2000 lines
    while (consoleOutput.childNodes.length > 2000) {
        consoleOutput.removeChild(consoleOutput.firstChild!);
    }

    // Auto-scroll
    consoleOutput.scrollTop = consoleOutput.scrollHeight;
}

function setServerOnline(online: boolean) {
    if (online) {
        statusDot.className = 'online';
        statusLabel.textContent = 'Online';
        startTime = Date.now();
    } else {
        statusDot.className = 'offline';
        statusLabel.textContent = 'Offline';
    }
}

api.onStdout((text) => appendLog(text, 'log-info'));
api.onStderr((text) => appendLog(text, 'log-error'));

api.onServerStatus((status) => {
    if (status.running) {
        // Process started but not necessarily listening yet — show 'Starting...'
        statusDot.className = 'offline';
        statusLabel.textContent = 'Starting...';
    } else {
        setServerOnline(false);
        appendLog(`  Server exited with code ${status.code}`, 'log-warn');
    }
});

// Uptime counter
setInterval(() => {
    api.serverIsRunning().then(running => {
        if (running) {
            const sec = Math.floor((Date.now() - startTime) / 1000);
            const h = Math.floor(sec / 3600);
            const m = Math.floor((sec % 3600) / 60);
            const s = sec % 60;
            statusUptime.textContent = `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
        }
    });
}, 1000);

btnStart.addEventListener('click', () => api.serverStart());
btnRestart.addEventListener('click', () => api.serverRestart());
btnStop.addEventListener('click', () => api.serverStop());

btnSend.addEventListener('click', sendInput);
consoleInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendInput(); });

function sendInput() {
    const text = consoleInput.value.trim();
    if (!text) return;
    consoleInput.value = '';

    // Send to server stdin — this makes commands/messages work in-game
    api.serverStdin(text);
    appendLog(`> ${text}`, 'log-command');
}

// ─── Config ──────────────────────────────────────────────────────────────────

const configListEl = document.getElementById('config-list')!;
const configEditor = document.getElementById('config-editor') as HTMLTextAreaElement;
const configDesc = document.getElementById('config-desc')!;
const btnSaveConfig = document.getElementById('btn-save-config')!;

let configLoaded = false;
let activeConfigFile = '';

const CONFIG_META: Record<string, { title: string; desc: string }> = {
    'config.json': { title: 'Server Config', desc: 'Core server settings — port, name, rates, limits' },
    'admin.json': { title: 'Admin Config', desc: 'Admin accounts and privilege levels' },
    'arenas.json': { title: 'Arenas', desc: 'PvP arena definitions and rules' },
    'boards.json': { title: 'Boards', desc: 'Notice board configuration' },
    'drops.json': { title: 'Drops', desc: 'Item drop tables and rates' },
    'extra.json': { title: 'Extra Settings', desc: 'Miscellaneous extra game settings' },
    'formulas.json': { title: 'Formulas', desc: 'Damage, experience, and stat formulas' },
    'guilds.json': { title: 'Guilds', desc: 'Guild system configuration' },
    'home.json': { title: 'Home', desc: 'Player home/inn settings' },
    'language.json': { title: 'Language', desc: 'Server text and message templates' },
    'limits.json': { title: 'Limits', desc: 'Character stat and gameplay limits' },
    'misc.json': { title: 'Misc', desc: 'Miscellaneous server options' },
    'npcs.json': { title: 'NPCs', desc: 'NPC behavior configuration' },
    'pk.json': { title: 'PK', desc: 'Player killing rules and settings' },
    'rates.json': { title: 'Rates', desc: 'Experience, drop, and gold rate multipliers' },
    'shops.json': { title: 'Shops', desc: 'NPC shop configuration' },
    'skills.json': { title: 'Skills', desc: 'Skill and spell configuration' },
    'speech.json': { title: 'Speech', desc: 'NPC dialogue configuration' },
};

async function loadConfigs() {
    const files = await api.configList();
    configLoaded = true;
    configListEl.innerHTML = '';

    for (const file of files) {
        const meta = CONFIG_META[file];
        const item = document.createElement('div');
        item.className = 'list-item';
        item.textContent = meta ? meta.title : file;
        item.addEventListener('click', () => {
            configListEl.querySelectorAll('.list-item').forEach(i => i.classList.remove('active'));
            item.classList.add('active');
            openConfig(file);
        });
        configListEl.appendChild(item);
    }

    if (files.length > 0) {
        (configListEl.firstChild as HTMLElement)?.classList.add('active');
        openConfig(files[0]);
    }
}

async function openConfig(file: string) {
    activeConfigFile = file;
    const content = await api.configRead(file);
    configEditor.value = content || '';

    const meta = CONFIG_META[file];
    configDesc.textContent = meta ? meta.desc : file;
}

btnSaveConfig.addEventListener('click', async () => {
    if (!activeConfigFile) return;
    const content = configEditor.value;
    try {
        JSON.parse(content);
    } catch {
        alert('Invalid JSON — cannot save!');
        return;
    }
    const ok = await api.configWrite(activeConfigFile, content);
    if (ok) {
        showToast(`Saved ${activeConfigFile}`);
    }
});

// ─── Database ────────────────────────────────────────────────────────────────

const dbTablesEl = document.getElementById('db-tables')!;
const dbTableView = document.getElementById('db-table-view')!;
const dbQueryInput = document.getElementById('db-query-input') as HTMLTextAreaElement;
const btnRunQuery = document.getElementById('btn-run-query')!;
const dbQueryResult = document.getElementById('db-query-result')!;

let dbLoaded = false;

async function loadDbTables() {
    const tables = await api.dbTables();
    dbLoaded = true;
    dbTablesEl.innerHTML = '';

    for (const t of tables) {
        const item = document.createElement('div');
        item.className = 'list-item';
        item.innerHTML = `${escapeHtml(t.name)} <span class="badge">${t.count}</span>`;
        item.addEventListener('click', () => {
            dbTablesEl.querySelectorAll('.list-item').forEach(i => i.classList.remove('active'));
            item.classList.add('active');
            loadDbRows(t.name);
        });
        dbTablesEl.appendChild(item);
    }

    if (tables.length > 0) {
        (dbTablesEl.firstChild as HTMLElement)?.classList.add('active');
        loadDbRows(tables[0].name);
    }
}

async function loadDbRows(table: string) {
    const result = await api.dbRows(table, 0, 100);
    if (result.error) {
        dbTableView.innerHTML = `<div style="padding:16px;color:var(--danger)">${escapeHtml(result.error)}</div>`;
        return;
    }

    const rows = result.rows || [];
    if (rows.length === 0) {
        dbTableView.innerHTML = '<div style="padding:16px;color:var(--text-dim)">No rows</div>';
        return;
    }

    const cols = Object.keys(rows[0]);
    let html = '<table><thead><tr>';
    for (const col of cols) {
        html += `<th>${escapeHtml(col)}</th>`;
    }
    html += '</tr></thead><tbody>';

    for (const row of rows) {
        html += '<tr>';
        for (const col of cols) {
            const val = row[col];
            const display = val === null ? '<em style="color:var(--text-dim)">null</em>' : escapeHtml(String(val));
            html += `<td>${display}</td>`;
        }
        html += '</tr>';
    }
    html += '</tbody></table>';

    dbTableView.innerHTML = html;
}

btnRunQuery.addEventListener('click', async () => {
    const sql = dbQueryInput.value.trim();
    if (!sql) return;

    const result = await api.dbQuery(sql);
    if (result.error) {
        dbQueryResult.innerHTML = `<div style="padding:12px 16px;color:var(--danger);font-family:var(--mono);font-size:12px">${escapeHtml(result.error)}</div>`;
        return;
    }

    const rows = result.rows || [];
    if (rows.length === 0) {
        dbQueryResult.innerHTML = '<div style="padding:12px 16px;color:var(--text-dim)">Query returned no results</div>';
        return;
    }

    // Render as table
    const cols = Object.keys(rows[0]);
    let html = '<div style="overflow:auto"><table><thead><tr>';
    for (const c of cols) html += `<th>${escapeHtml(c)}</th>`;
    html += '</tr></thead><tbody>';
    for (const r of rows) {
        html += '<tr>';
        for (const c of cols) html += `<td>${r[c] === null ? '<em style="color:var(--text-dim)">null</em>' : escapeHtml(String(r[c]))}</td>`;
        html += '</tr>';
    }
    html += '</tbody></table></div>';
    dbQueryResult.innerHTML = html;
});

// ─── Files ───────────────────────────────────────────────────────────────────

const fileListEl = document.getElementById('file-list')!;
const fileBreadcrumb = document.getElementById('file-breadcrumb')!;
const fileEditor = document.getElementById('file-editor') as HTMLTextAreaElement;
const filePreview = document.getElementById('file-preview')!;
const fileInfo = document.getElementById('file-info')!;
const btnSaveFile = document.getElementById('btn-save-file')!;

let filesLoaded = false;
let currentDir = '.';
let activeFilePath = '';

async function loadDir(dir: string) {
    const entries = await api.fsList(dir);
    filesLoaded = true;
    currentDir = dir;

    fileBreadcrumb.textContent = dir === '.' ? 'EOCobra/' : dir + '/';
    fileListEl.innerHTML = '';

    // Parent directory
    if (dir && dir !== '.') {
        const parent = dir.split('/').slice(0, -1).join('/') || '.';
        const item = document.createElement('div');
        item.className = 'list-item is-dir';
        item.textContent = '⬆ ..';
        item.addEventListener('click', () => loadDir(parent));
        fileListEl.appendChild(item);
    }

    for (const entry of entries) {
        const item = document.createElement('div');
        item.className = 'list-item' + (entry.isDir ? ' is-dir' : '');

        if (entry.isDir) {
            item.textContent = `📁 ${entry.name}`;
            item.addEventListener('click', () => loadDir(entry.path));
        } else {
            const sizeStr = formatSize(entry.size);
            item.innerHTML = `<span>${entry.name}</span><span class="badge">${sizeStr}</span>`;
            item.addEventListener('click', () => openFile(entry.path, entry.name, entry.size));
        }

        fileListEl.appendChild(item);
    }
}

async function openFile(relPath: string, name: string, size: number) {
    activeFilePath = relPath;
    fileInfo.textContent = `${name} — ${formatSize(size)}`;
    const content = await api.fsRead(relPath);

    // Check if editable (JSON, TS, TXT, etc.)
    const editable = /\.(json|ts|js|txt|cfg|ini|md|yaml|yml|toml|html|css|xml)$/i.test(name);

    if (editable && content) {
        fileEditor.style.display = 'block';
        filePreview.style.display = 'none';
        btnSaveFile.style.display = 'inline-block';
        fileEditor.value = content;
    } else {
        fileEditor.style.display = 'none';
        filePreview.style.display = 'block';
        btnSaveFile.style.display = 'none';
        filePreview.textContent = content || '(cannot read file)';
    }
}

btnSaveFile.addEventListener('click', async () => {
    if (!activeFilePath) return;
    const ok = await api.fsWrite(activeFilePath, fileEditor.value);
    if (ok) showToast(`Saved ${activeFilePath.split('/').pop()}`);
});

function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

// ─── Logs ────────────────────────────────────────────────────────────────────

const logsOutput = document.getElementById('logs-output')!;
const logFilterCheckboxes = document.querySelectorAll<HTMLInputElement>('#log-filters input[type="checkbox"]');

const logEntries: { text: string; cat: string; ts: string }[] = [];

function addLogEntry(text: string, cat: string, ts: string) {
    logEntries.push({ text, cat, ts });
    if (logEntries.length > 5000) logEntries.splice(0, 1000);
    renderFilteredLogs();
}

function renderFilteredLogs() {
    const active = new Set<string>();
    logFilterCheckboxes.forEach(cb => {
        if (cb.checked) active.add('log-' + cb.dataset.cat);
    });

    // Only show last 500 filtered entries for performance
    const filtered = logEntries.filter(e => active.has(e.cat)).slice(-500);

    logsOutput.innerHTML = filtered.map(e =>
        `<div><span class="log-time">${e.ts}</span><span class="${e.cat}">${escapeHtml(e.text)}</span></div>`
    ).join('');

    logsOutput.scrollTop = logsOutput.scrollHeight;
}

logFilterCheckboxes.forEach(cb => {
    cb.addEventListener('change', renderFilteredLogs);
});

// ─── Utilities ───────────────────────────────────────────────────────────────

function escapeHtml(text: string): string {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function showToast(message: string) {
    const toast = document.createElement('div');
    toast.textContent = message;
    toast.style.cssText = `
        position: fixed; bottom: 20px; right: 20px;
        background: var(--accent); color: #000;
        padding: 10px 20px; border-radius: 6px;
        font-weight: 600; font-size: 13px;
        z-index: 9999; animation: fadeIn 0.2s;
    `;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2500);
}
