/**
 * Console — Live console output viewer with server controls, 
 * server message input, and admin command input.
 */

import { bus, api, type LogEntry } from '../ws';

let lines: LogEntry[] = [];
let autoScroll = true;

export function renderConsole(container: HTMLElement) {
    container.innerHTML = `
        <div class="row">
            <div class="panel" style="flex: 2;">
                <div class="panel-header">
                    <h2>🖥 Console Output <span class="badge" id="line-count">0</span></h2>
                    <div style="display:flex; gap:6px;">
                        <button class="btn" id="btn-autoscroll" title="Auto-scroll">↓ Auto</button>
                        <button class="btn" id="btn-clear" title="Clear console">✕ Clear</button>
                    </div>
                </div>
                <div class="console-output" id="console-output"></div>
            </div>
            <div style="flex: 1; display: flex; flex-direction: column; gap: 16px;">
                <div class="panel">
                    <div class="panel-header">
                        <h2>🎮 Server Controls</h2>
                    </div>
                    <div class="panel-body">
                        <div class="server-controls">
                            <button class="btn btn-accent" id="btn-start">▶ Start</button>
                            <button class="btn btn-warning" id="btn-restart">↻ Restart</button>
                            <button class="btn btn-danger" id="btn-shutdown">⏻ Shutdown</button>
                            <button class="btn btn-danger" id="btn-exit" style="border-style:dashed;">✕ Exit</button>
                        </div>
                        <div id="players-section" style="margin-top: 14px;"></div>
                    </div>
                </div>
                <div class="panel">
                    <div class="panel-header"><h2>💬 Server Message</h2></div>
                    <div class="panel-body">
                        <div class="input-group">
                            <input class="input" id="input-msg" placeholder="Broadcast a message to all players..." />
                            <button class="btn btn-accent" id="btn-send-msg">Send</button>
                        </div>
                    </div>
                </div>
                <div class="panel">
                    <div class="panel-header"><h2>⚡ Admin Command</h2></div>
                    <div class="panel-body">
                        <div class="input-group">
                            <input class="input" id="input-cmd" placeholder="$command args..." />
                            <button class="btn" id="btn-send-cmd">Run</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    const output = document.getElementById('console-output')!;
    const lineCount = document.getElementById('line-count')!;

    // Render existing lines
    function renderLines() {
        output.innerHTML = lines.map(l => lineHtml(l)).join('');
        lineCount.textContent = String(lines.length);
        if (autoScroll) output.scrollTop = output.scrollHeight;
    }

    function lineHtml(l: LogEntry): string {
        const t = new Date(l.timestamp);
        const time = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}`;
        return `<div class="log-line"><span class="log-time">${time}</span><span class="log-text cat-${l.category}">${escHtml(l.text)}</span></div>`;
    }

    function appendLine(l: LogEntry) {
        lines.push(l);
        if (lines.length > 2000) lines.splice(0, lines.length - 2000);
        output.insertAdjacentHTML('beforeend', lineHtml(l));
        lineCount.textContent = String(lines.length);
        if (autoScroll) output.scrollTop = output.scrollHeight;
    }

    // Load history
    const onHistory = (entries: LogEntry[]) => { lines = entries; renderLines(); };
    const onLog = (entry: LogEntry) => appendLine(entry);
    bus.on<LogEntry[]>('log:history', onHistory);
    bus.on<LogEntry>('log', onLog);

    renderLines();

    // Auto-scroll toggle
    const btnAutoScroll = document.getElementById('btn-autoscroll')!;
    btnAutoScroll.style.opacity = autoScroll ? '1' : '0.5';
    btnAutoScroll.addEventListener('click', () => {
        autoScroll = !autoScroll;
        btnAutoScroll.style.opacity = autoScroll ? '1' : '0.5';
        if (autoScroll) output.scrollTop = output.scrollHeight;
    });

    // Clear
    document.getElementById('btn-clear')!.addEventListener('click', () => {
        lines = [];
        output.innerHTML = '';
        lineCount.textContent = '0';
    });

    // Server controls with confirmation
    document.getElementById('btn-start')!.addEventListener('click', () => {
        // Start is a no-op if already running (server is always running in this embedded model)
        appendLine({ timestamp: Date.now(), category: 'info', text: '  Server is already running (embedded mode).' });
    });
    document.getElementById('btn-restart')!.addEventListener('click', () => {
        showConfirm('Restart Server', 'This will save all characters and restart the server process.', async () => {
            await api('/api/server/restart', { method: 'POST' });
        });
    });
    document.getElementById('btn-shutdown')!.addEventListener('click', () => {
        showConfirm('Shutdown Server', 'This will save all characters and stop the server.', async () => {
            await api('/api/server/shutdown', { method: 'POST' });
        });
    });
    document.getElementById('btn-exit')!.addEventListener('click', () => {
        showConfirm('Force Exit', 'This will immediately kill the server process without saving!', async () => {
            await api('/api/server/exit', { method: 'POST' });
        });
    });

    // Server message
    const inputMsg = document.getElementById('input-msg') as HTMLInputElement;
    const sendMsg = async () => {
        const message = inputMsg.value.trim();
        if (!message) return;
        await api('/api/servermsg', { method: 'POST', body: JSON.stringify({ message }) });
        inputMsg.value = '';
    };
    document.getElementById('btn-send-msg')!.addEventListener('click', sendMsg);
    inputMsg.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendMsg(); });

    // Admin command
    const inputCmd = document.getElementById('input-cmd') as HTMLInputElement;
    const sendCmd = async () => {
        const command = inputCmd.value.trim();
        if (!command) return;
        await api('/api/command', { method: 'POST', body: JSON.stringify({ command }) });
        inputCmd.value = '';
    };
    document.getElementById('btn-send-cmd')!.addEventListener('click', sendCmd);
    inputCmd.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendCmd(); });

    // Players section (updated via status)
    const playersSection = document.getElementById('players-section')!;
    const updatePlayers = (status: any) => {
        if (status.playerNames && status.playerNames.length > 0) {
            playersSection.innerHTML = `
                <div style="font-size: 11px; color: var(--text-dim); margin-bottom: 6px;">Online Players</div>
                <div class="player-list">
                    ${status.playerNames.map((n: string) => `<span class="player-tag">${escHtml(n)}</span>`).join('')}
                </div>`;
        } else {
            playersSection.innerHTML = `<div style="font-size: 11px; color: var(--text-dim);">No players online</div>`;
        }
    };
    bus.on('status', updatePlayers);
}

function escHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function showConfirm(title: string, text: string, onConfirm: () => void) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal">
            <h3>${title}</h3>
            <p>${text}</p>
            <div class="modal-actions">
                <button class="btn" id="modal-cancel">Cancel</button>
                <button class="btn btn-danger" id="modal-confirm">Confirm</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector('#modal-cancel')!.addEventListener('click', () => overlay.remove());
    overlay.querySelector('#modal-confirm')!.addEventListener('click', () => { onConfirm(); overlay.remove(); });
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
}
