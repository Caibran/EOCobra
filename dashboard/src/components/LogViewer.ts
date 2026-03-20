/**
 * LogViewer — Categorized log viewer with filters, search, and auto-scroll.
 * Categories: errors, debug, chat, commands, network, warnings
 */

import { bus, type LogEntry, type LogCategory } from '../ws';

const CATEGORIES: { id: LogCategory; label: string; icon: string }[] = [
    { id: 'error', label: 'Errors', icon: '🔴' },
    { id: 'warn', label: 'Warnings', icon: '🟡' },
    { id: 'chat', label: 'Chat', icon: '💬' },
    { id: 'command', label: 'Commands', icon: '⚡' },
    { id: 'net', label: 'Network', icon: '🌐' },
    { id: 'debug', label: 'Debug', icon: '🔧' },
    { id: 'info', label: 'Info', icon: 'ℹ️' },
];

let allLogs: LogEntry[] = [];
let activeFilters: Set<LogCategory> = new Set(['error', 'warn', 'chat', 'command', 'net', 'debug', 'info']);
let searchQuery = '';
let autoScroll = true;

export function renderLogViewer(container: HTMLElement) {
    container.innerHTML = `
        <div class="panel" style="height:calc(100vh - 140px); display:flex; flex-direction:column;">
            <div class="panel-header" style="flex-shrink:0;">
                <h2>📋 Log Viewer <span class="badge" id="log-count">0</span></h2>
                <div style="display:flex; gap:6px;">
                    <button class="btn" id="btn-log-autoscroll">↓ Auto</button>
                    <button class="btn" id="btn-log-clear">✕ Clear</button>
                </div>
            </div>
            <div style="padding: 12px 20px; display:flex; gap:8px; align-items:center; border-bottom: 1px solid var(--border); flex-shrink:0;">
                <div class="log-filters" id="log-filters">
                    ${CATEGORIES.map(c => `
                        <span class="log-filter cat-${c.id} ${activeFilters.has(c.id) ? 'active' : ''}" data-cat="${c.id}">
                            ${c.icon} ${c.label}
                        </span>
                    `).join('')}
                </div>
                <input class="input" id="log-search" placeholder="Search logs..." style="max-width:200px; font-size:12px;" value="${escAttr(searchQuery)}" />
            </div>
            <div class="console-output" id="log-output" style="flex:1; border-radius:0 0 var(--radius-lg) var(--radius-lg);"></div>
        </div>
    `;

    const output = document.getElementById('log-output')!;
    const countBadge = document.getElementById('log-count')!;

    function filtered(): LogEntry[] {
        return allLogs.filter(l => {
            if (!activeFilters.has(l.category)) return false;
            if (searchQuery && !l.text.toLowerCase().includes(searchQuery.toLowerCase())) return false;
            return true;
        });
    }

    function renderLogs() {
        const logs = filtered();
        output.innerHTML = logs.map(l => lineHtml(l)).join('');
        countBadge.textContent = String(logs.length);
        if (autoScroll) output.scrollTop = output.scrollHeight;
    }

    function lineHtml(l: LogEntry): string {
        const t = new Date(l.timestamp);
        const time = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}.${String(t.getMilliseconds()).padStart(3, '0')}`;
        const cat = CATEGORIES.find(c => c.id === l.category);
        return `<div class="log-line"><span class="log-time">${time}</span><span style="font-size:11px;">${cat?.icon || ''}</span><span class="log-text cat-${l.category}">${escHtml(l.text)}</span></div>`;
    }

    function appendLog(l: LogEntry) {
        allLogs.push(l);
        if (allLogs.length > 5000) allLogs.splice(0, allLogs.length - 5000);
        if (activeFilters.has(l.category) && (!searchQuery || l.text.toLowerCase().includes(searchQuery.toLowerCase()))) {
            output.insertAdjacentHTML('beforeend', lineHtml(l));
            countBadge.textContent = String(filtered().length);
            if (autoScroll) output.scrollTop = output.scrollHeight;
        }
    }

    // Load history
    const onHistory = (entries: LogEntry[]) => { allLogs = entries; renderLogs(); };
    const onLog = (entry: LogEntry) => appendLog(entry);
    bus.on<LogEntry[]>('log:history', onHistory);
    bus.on<LogEntry>('log', onLog);

    renderLogs();

    // Filter toggles
    container.querySelectorAll<HTMLElement>('.log-filter').forEach(el => {
        el.addEventListener('click', () => {
            const cat = el.dataset.cat as LogCategory;
            if (activeFilters.has(cat)) {
                activeFilters.delete(cat);
                el.classList.remove('active');
            } else {
                activeFilters.add(cat);
                el.classList.add('active');
            }
            renderLogs();
        });
    });

    // Search
    const searchInput = document.getElementById('log-search') as HTMLInputElement;
    let searchTimeout: number;
    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimeout);
        searchTimeout = window.setTimeout(() => {
            searchQuery = searchInput.value;
            renderLogs();
        }, 200);
    });

    // Auto-scroll
    const btnAutoScroll = document.getElementById('btn-log-autoscroll')!;
    btnAutoScroll.style.opacity = autoScroll ? '1' : '0.5';
    btnAutoScroll.addEventListener('click', () => {
        autoScroll = !autoScroll;
        btnAutoScroll.style.opacity = autoScroll ? '1' : '0.5';
        if (autoScroll) output.scrollTop = output.scrollHeight;
    });

    // Clear
    document.getElementById('btn-log-clear')!.addEventListener('click', () => {
        allLogs = [];
        output.innerHTML = '';
        countBadge.textContent = '0';
    });
}

function escHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escAttr(s: string): string {
    return s.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
