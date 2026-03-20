/**
 * ConfigEditor — Tab-based JSON editor for all config files
 * with field descriptions, tips, and raw JSON editing mode.
 */

import { api } from '../ws';

interface ConfigSchema {
    title: string;
    description: string;
    icon: string;
    fields: Record<string, { description: string; type: string; tip?: string; min?: number; max?: number }>;
}

interface ConfigFile {
    file: string;
    schema: ConfigSchema;
}

let configs: ConfigFile[] = [];
let activeFile = '';
let activeContent: any = null;
let activeSchema: ConfigSchema | null = null;
let rawMode = false;
let dirty = false;

export async function renderConfigEditor(container: HTMLElement) {
    container.innerHTML = `<div class="panel"><div class="panel-header"><h2>⚙ Loading configs...</h2></div></div>`;

    if (configs.length === 0) {
        configs = await api<ConfigFile[]>('/api/config');
    }
    if (!activeFile && configs.length > 0) {
        activeFile = configs[0].file;
    }

    renderUI(container);
}

async function loadConfig(file: string) {
    const data = await api<{ content: any; schema: ConfigSchema }>(`/api/config/${file}`);
    activeContent = data.content;
    activeSchema = data.schema;
    dirty = false;
}

async function saveConfig(file: string, content: any) {
    await api(`/api/config/${file}`, {
        method: 'PUT',
        body: JSON.stringify({ content }),
    });
    dirty = false;
}

async function renderUI(container: HTMLElement) {
    await loadConfig(activeFile);

    container.innerHTML = `
        <div class="panel">
            <div class="panel-header">
                <h2>⚙ Config Editor ${dirty ? '<span class="badge" style="background:var(--yellow-dim);color:var(--yellow)">Unsaved</span>' : ''}</h2>
                <div style="display:flex; gap:6px;">
                    <button class="btn" id="btn-toggle-mode">${rawMode ? '📋 Visual' : '{ } Raw JSON'}</button>
                    <button class="btn btn-accent" id="btn-save-config">💾 Save</button>
                </div>
            </div>
            <div class="panel-body" style="padding: 12px 20px;">
                <div class="tabs" id="config-tabs">
                    ${configs.map(c => `
                        <div class="tab ${c.file === activeFile ? 'active' : ''}" data-file="${c.file}">
                            ${c.schema.icon} ${c.schema.title}
                        </div>
                    `).join('')}
                </div>
                ${activeSchema ? `
                    <div class="config-desc">
                        <span class="desc-icon">${activeSchema.icon}</span>
                        <span>${activeSchema.description}</span>
                    </div>
                ` : ''}
                <div id="config-editor-area"></div>
            </div>
        </div>
    `;

    // Tab click handlers
    container.querySelectorAll<HTMLElement>('.tab[data-file]').forEach(tab => {
        tab.addEventListener('click', async () => {
            activeFile = tab.dataset.file!;
            rawMode = false;
            await renderUI(container);
        });
    });

    // Toggle mode
    document.getElementById('btn-toggle-mode')!.addEventListener('click', async () => {
        rawMode = !rawMode;
        renderEditorArea();
    });

    // Save
    document.getElementById('btn-save-config')!.addEventListener('click', async () => {
        if (rawMode) {
            const textarea = document.querySelector('.json-raw-editor') as HTMLTextAreaElement;
            try {
                activeContent = JSON.parse(textarea.value);
            } catch (e) {
                alert('Invalid JSON!');
                return;
            }
        }
        await saveConfig(activeFile, activeContent);
        await renderUI(container);
    });

    renderEditorArea();
}

function renderEditorArea() {
    const area = document.getElementById('config-editor-area')!;

    if (rawMode) {
        area.innerHTML = `<textarea class="json-raw-editor" spellcheck="false">${JSON.stringify(activeContent, null, 2)}</textarea>`;
        const textarea = area.querySelector('textarea')!;
        textarea.addEventListener('input', () => { dirty = true; });
        // Handle Tab key for indentation
        textarea.addEventListener('keydown', (e) => {
            if (e.key === 'Tab') {
                e.preventDefault();
                const start = textarea.selectionStart;
                const end = textarea.selectionEnd;
                textarea.value = textarea.value.substring(0, start) + '  ' + textarea.value.substring(end);
                textarea.selectionStart = textarea.selectionEnd = start + 2;
            }
        });
        return;
    }

    // Visual mode — render fields
    const fields = flattenObj(activeContent);
    area.innerHTML = `
        <div class="json-editor">
            ${fields.map(([path, value]) => {
        const schema = activeSchema?.fields[path] || activeSchema?.fields[path.replace(/\.\w+$/, '.*')] || null;
        const type = typeof value;
        return `
                    <div class="json-field">
                        <div class="json-field-label">
                            ${schema?.description || pathToLabel(path)}
                            <span class="field-path">${path}</span>
                            ${schema?.tip ? `<span class="field-tip">💡 ${schema.tip}</span>` : ''}
                        </div>
                        ${type === 'boolean' ? `
                            <select class="json-field-input" data-path="${path}" data-type="boolean">
                                <option value="true" ${value ? 'selected' : ''}>true</option>
                                <option value="false" ${!value ? 'selected' : ''}>false</option>
                            </select>
                        ` : `
                            <input class="json-field-input" data-path="${path}" data-type="${type}"
                                   value="${escAttr(String(value))}"
                                   ${type === 'number' ? `type="number" ${schema?.min !== undefined ? `min="${schema.min}"` : ''} ${schema?.max !== undefined ? `max="${schema.max}"` : ''}` : 'type="text"'}
                            />
                        `}
                    </div>
                `;
    }).join('')}
        </div>
    `;

    // Bind change handlers
    area.querySelectorAll<HTMLElement>('.json-field-input').forEach(input => {
        input.addEventListener('change', () => {
            const p = input.dataset.path!;
            const t = input.dataset.type!;
            let val: any = (input as HTMLInputElement).value;
            if (t === 'number') val = Number(val);
            if (t === 'boolean') val = val === 'true';
            setPath(activeContent, p, val);
            dirty = true;
        });
    });
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function flattenObj(obj: any, prefix = ''): [string, any][] {
    const result: [string, any][] = [];
    for (const [key, val] of Object.entries(obj)) {
        const p = prefix ? `${prefix}.${key}` : key;
        if (val && typeof val === 'object' && !Array.isArray(val)) {
            result.push(...flattenObj(val, p));
        } else {
            result.push([p, val]);
        }
    }
    return result;
}

function setPath(obj: any, path: string, value: any) {
    const parts = path.split('.');
    let current = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        current = current[parts[i]];
    }
    current[parts[parts.length - 1]] = value;
}

function pathToLabel(path: string): string {
    const last = path.split('.').pop()!;
    return last.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase());
}

function escAttr(s: string): string {
    return s.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
