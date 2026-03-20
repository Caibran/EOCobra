/**
 * FileTree — Directory browser with file viewer/editor,
 * create, and delete support.
 */

import { api } from '../ws';

interface FileEntry {
    name: string;
    path: string;
    isDir: boolean;
    size?: number;
}

let currentDir = '.';
let dirStack: string[] = ['.'];
let entries: FileEntry[] = [];
let openFile: { path: string; content: string } | null = null;
let fileDirty = false;

export async function renderFileTree(container: HTMLElement) {
    container.innerHTML = `<div class="panel" style="height:calc(100vh - 140px);"><div class="panel-header"><h2>📁 Loading...</h2></div></div>`;

    await loadDir(currentDir);
    renderUI(container);
}

async function loadDir(dir: string) {
    entries = await api<FileEntry[]>(`/api/files?path=${encodeURIComponent(dir)}`);
    currentDir = dir;
}

async function loadFile(filePath: string) {
    const data = await api<{ content: string; path: string }>(`/api/file?path=${encodeURIComponent(filePath)}`);
    openFile = data;
    fileDirty = false;
}

async function renderUI(container: HTMLElement) {
    const breadcrumb = currentDir === '.' ? 'EOCobra' : currentDir.replace(/^\.\//, '');

    container.innerHTML = `
        <div class="panel" style="height:calc(100vh - 140px); display:flex; flex-direction:column;">
            <div class="panel-header" style="flex-shrink:0;">
                <h2>📁 File Manager</h2>
                <div style="display:flex; gap:6px;">
                    <button class="btn" id="btn-new-file">+ File</button>
                    <button class="btn" id="btn-new-dir">+ Folder</button>
                    ${openFile ? `<button class="btn btn-accent" id="btn-save-file">💾 Save</button>` : ''}
                </div>
            </div>
            <div class="file-tree-container" style="flex:1; min-height:0;">
                <div class="file-tree">
                    <div style="padding: 6px 8px; font-size:11px; color:var(--text-dim); display:flex; align-items:center; gap:6px; margin-bottom:4px;">
                        ${currentDir !== '.' ? `<span class="tree-item" id="btn-up" style="padding:3px 6px; cursor:pointer;">⬆ ..</span>` : ''}
                        <span style="flex:1;">${escHtml(breadcrumb)}</span>
                    </div>
                    ${entries.map(e => `
                        <div class="tree-item ${e.isDir ? 'dir' : ''} ${openFile?.path === e.path ? 'active' : ''}" 
                             data-path="${escAttr(e.path)}" data-dir="${e.isDir}">
                            <span class="tree-icon">${e.isDir ? '📂' : fileIcon(e.name)}</span>
                            <span style="flex:1;">${escHtml(e.name)}</span>
                            ${!e.isDir && e.size !== undefined ? `<span style="font-size:10px; color:var(--text-dim);">${formatSize(e.size)}</span>` : ''}
                            <span class="tree-delete" data-delete="${escAttr(e.path)}" title="Delete" 
                                  style="opacity:0; font-size:12px; cursor:pointer; color:var(--red); transition:opacity 0.15s;">✕</span>
                        </div>
                    `).join('')}
                    ${entries.length === 0 ? '<div class="empty-state"><div class="empty-icon">📭</div>Empty directory</div>' : ''}
                </div>
                <div class="file-editor">
                    ${openFile ? `
                        <div class="file-editor-header">
                            <span>${escHtml(openFile.path)}</span>
                            ${fileDirty ? '<span style="color:var(--yellow);">● Unsaved</span>' : '<span style="color:var(--accent);">✓ Saved</span>'}
                        </div>
                        <textarea class="file-editor-content" id="file-content" spellcheck="false">${escHtml(openFile.content)}</textarea>
                    ` : `
                        <div class="empty-state" style="flex:1; display:flex; align-items:center; justify-content:center; flex-direction:column;">
                            <div class="empty-icon">📄</div>
                            Select a file to view & edit
                        </div>
                    `}
                </div>
            </div>
        </div>
    `;

    // Show delete button on hover
    container.querySelectorAll<HTMLElement>('.tree-item').forEach(item => {
        const del = item.querySelector('.tree-delete') as HTMLElement | null;
        if (del) {
            item.addEventListener('mouseenter', () => del.style.opacity = '1');
            item.addEventListener('mouseleave', () => del.style.opacity = '0');
        }
    });

    // Navigate into directory or open file
    container.querySelectorAll<HTMLElement>('.tree-item[data-path]').forEach(item => {
        item.addEventListener('click', async (e) => {
            if ((e.target as HTMLElement).dataset.delete) return;
            const p = item.dataset.path!;
            const isDir = item.dataset.dir === 'true';
            if (isDir) {
                dirStack.push(currentDir);
                await loadDir(p);
                openFile = null;
                renderUI(container);
            } else {
                await loadFile(p);
                renderUI(container);
            }
        });
    });

    // Go up
    document.getElementById('btn-up')?.addEventListener('click', async () => {
        const parent = dirStack.pop() || '.';
        await loadDir(parent);
        openFile = null;
        renderUI(container);
    });

    // Delete
    container.querySelectorAll<HTMLElement>('[data-delete]').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const filePath = btn.dataset.delete!;
            if (!confirm(`Delete "${filePath}"?`)) return;
            await api('/api/file', { method: 'DELETE', body: JSON.stringify({ filePath }) });
            if (openFile?.path === filePath) openFile = null;
            await loadDir(currentDir);
            renderUI(container);
        });
    });

    // New file
    document.getElementById('btn-new-file')?.addEventListener('click', async () => {
        const name = prompt('New file name:');
        if (!name) return;
        const filePath = currentDir === '.' ? name : `${currentDir}/${name}`;
        await api('/api/file', { method: 'POST', body: JSON.stringify({ filePath, isDir: false }) });
        await loadDir(currentDir);
        renderUI(container);
    });

    // New directory
    document.getElementById('btn-new-dir')?.addEventListener('click', async () => {
        const name = prompt('New folder name:');
        if (!name) return;
        const filePath = currentDir === '.' ? name : `${currentDir}/${name}`;
        await api('/api/file', { method: 'POST', body: JSON.stringify({ filePath, isDir: true }) });
        await loadDir(currentDir);
        renderUI(container);
    });

    // File editing
    const fileContent = document.getElementById('file-content') as HTMLTextAreaElement | null;
    if (fileContent) {
        fileContent.addEventListener('input', () => {
            fileDirty = true;
            if (openFile) openFile.content = fileContent.value;
            const header = container.querySelector('.file-editor-header span:last-child') as HTMLElement;
            if (header) { header.textContent = '● Unsaved'; header.style.color = 'var(--yellow)'; }
        });
        // Tab support
        fileContent.addEventListener('keydown', (e) => {
            if (e.key === 'Tab') {
                e.preventDefault();
                const start = fileContent.selectionStart;
                const end = fileContent.selectionEnd;
                fileContent.value = fileContent.value.substring(0, start) + '  ' + fileContent.value.substring(end);
                fileContent.selectionStart = fileContent.selectionEnd = start + 2;
            }
        });
    }

    // Save file
    document.getElementById('btn-save-file')?.addEventListener('click', async () => {
        if (!openFile) return;
        await api('/api/file', { method: 'PUT', body: JSON.stringify({ filePath: openFile.path, content: openFile.content }) });
        fileDirty = false;
        renderUI(container);
    });
}

// ── Helpers ──

function fileIcon(name: string): string {
    const ext = name.split('.').pop()?.toLowerCase();
    const icons: Record<string, string> = {
        ts: '🟦', js: '🟨', json: '📋', md: '📝', sql: '🗃', db: '💾',
        css: '🎨', html: '🌐', xml: '📰', txt: '📄', sh: '⚙️',
        ini: '⚙️', yml: '📋', yaml: '📋', emf: '🗺', eif: '⚔️',
        enf: '👤', esf: '✨', ecf: '🎓',
    };
    return icons[ext || ''] || '📄';
}

function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}K`;
    return `${(bytes / 1024 / 1024).toFixed(1)}M`;
}

function escHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escAttr(s: string): string {
    return s.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
