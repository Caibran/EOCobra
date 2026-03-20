/**
 * DatabaseView — SQLite table browser with row viewer,
 * inline editing, and raw SQL query support.
 */

import { api } from '../ws';

interface TableInfo {
    name: string;
    count: number;
    columns: { name: string; type: string; pk: number; notnull: number; dflt: string | null }[];
}

let tables: TableInfo[] = [];
let activeTable = '';
let rows: any[] = [];
let totalRows = 0;
let currentPage = 0;
let pageSize = 50;
let columns: string[] = [];
let sqlMode = false;
let sqlResult: any[] | null = null;
let sqlError: string | null = null;

export async function renderDatabaseView(container: HTMLElement) {
    container.innerHTML = `<div class="panel"><div class="panel-header"><h2>🗄 Loading database...</h2></div></div>`;

    if (tables.length === 0) {
        tables = await api<TableInfo[]>('/api/db/tables');
    }
    if (!activeTable && tables.length > 0) {
        activeTable = tables[0].name;
    }

    renderUI(container);
}

async function loadTable(table: string, page = 0) {
    const data = await api<{ rows: any[]; total: number; page: number; limit: number }>(
        `/api/db/table/${table}?page=${page}&limit=${pageSize}`
    );
    rows = data.rows;
    totalRows = data.total;
    currentPage = data.page;
    const tableInfo = tables.find(t => t.name === table);
    columns = tableInfo ? tableInfo.columns.map(c => c.name) : (rows.length > 0 ? Object.keys(rows[0]) : []);
}

async function renderUI(container: HTMLElement) {
    await loadTable(activeTable, currentPage);
    const totalPages = Math.ceil(totalRows / pageSize);

    container.innerHTML = `
        <div class="panel">
            <div class="panel-header">
                <h2>🗄 Database Viewer</h2>
                <div style="display:flex; gap:6px;">
                    <button class="btn" id="btn-toggle-sql">${sqlMode ? '📊 Table View' : '⚡ SQL Query'}</button>
                    <button class="btn" id="btn-refresh-db">↻ Refresh</button>
                </div>
            </div>
            <div class="panel-body">
                <div class="db-table-list">
                    ${tables.map(t => `
                        <button class="db-table-btn ${t.name === activeTable ? 'active' : ''}" data-table="${t.name}">
                            ${t.name}<span class="count">(${t.count})</span>
                        </button>
                    `).join('')}
                </div>

                ${sqlMode ? `
                    <div style="margin-bottom: 12px;">
                        <textarea class="sql-editor" id="sql-input" placeholder="SELECT * FROM accounts LIMIT 10;" spellcheck="false"></textarea>
                        <div style="margin-top:8px; display:flex; gap:8px; align-items:center;">
                            <button class="btn btn-accent" id="btn-run-sql">▶ Run Query</button>
                            <span style="font-size:11px; color:var(--text-dim);">Read-only queries only</span>
                        </div>
                    </div>
                    ${sqlError ? `<div style="padding:12px; color:var(--red); font-family:var(--font-mono); font-size:12px; background:var(--red-dim); border-radius:var(--radius);">${escHtml(sqlError)}</div>` : ''}
                    ${sqlResult ? renderResultTable(sqlResult) : ''}
                ` : `
                    <div class="data-table-wrap">
                        <table class="data-table">
                            <thead>
                                <tr>${columns.map(c => `<th>${escHtml(c)}</th>`).join('')}</tr>
                            </thead>
                            <tbody>
                                ${rows.length ? rows.map(r => `
                                    <tr>${columns.map(c => `<td title="${escAttr(String(r[c] ?? ''))}">${escHtml(String(r[c] ?? ''))}</td>`).join('')}</tr>
                                `).join('') : `
                                    <tr><td colspan="${columns.length}" style="text-align:center; padding:20px; color:var(--text-dim);">No data</td></tr>
                                `}
                            </tbody>
                        </table>
                    </div>
                    <div class="db-pagination">
                        <span>Showing ${currentPage * pageSize + 1}–${Math.min((currentPage + 1) * pageSize, totalRows)} of ${totalRows} rows</span>
                        <div style="display:flex; gap:6px;">
                            <button class="btn" id="btn-prev-page" ${currentPage <= 0 ? 'disabled style="opacity:0.4"' : ''}>← Prev</button>
                            <button class="btn" id="btn-next-page" ${currentPage >= totalPages - 1 ? 'disabled style="opacity:0.4"' : ''}>Next →</button>
                        </div>
                    </div>
                `}
            </div>
        </div>
    `;

    // Table selection
    container.querySelectorAll<HTMLElement>('.db-table-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            activeTable = btn.dataset.table!;
            currentPage = 0;
            sqlMode = false;
            await renderUI(container);
        });
    });

    // Toggle SQL mode
    document.getElementById('btn-toggle-sql')!.addEventListener('click', async () => {
        sqlMode = !sqlMode;
        sqlResult = null;
        sqlError = null;
        await renderUI(container);
    });

    // Refresh
    document.getElementById('btn-refresh-db')!.addEventListener('click', async () => {
        tables = await api<TableInfo[]>('/api/db/tables');
        await renderUI(container);
    });

    // SQL execution
    if (sqlMode) {
        document.getElementById('btn-run-sql')!.addEventListener('click', async () => {
            const input = document.getElementById('sql-input') as HTMLTextAreaElement;
            const sql = input.value.trim();
            if (!sql) return;
            try {
                const result = await api<{ rows: any[]; error?: string }>('/api/db/query', {
                    method: 'POST',
                    body: JSON.stringify({ sql }),
                });
                if (result.error) {
                    sqlError = result.error;
                    sqlResult = null;
                } else {
                    sqlResult = result.rows;
                    sqlError = null;
                }
            } catch (e: any) {
                sqlError = e.message;
                sqlResult = null;
            }
            await renderUI(container);
        });
    }

    // Pagination
    document.getElementById('btn-prev-page')?.addEventListener('click', async () => {
        if (currentPage > 0) { currentPage--; await renderUI(container); }
    });
    document.getElementById('btn-next-page')?.addEventListener('click', async () => {
        if (currentPage < totalPages - 1) { currentPage++; await renderUI(container); }
    });
}

function renderResultTable(data: any[]): string {
    if (!data.length) return '<div class="empty-state"><div class="empty-icon">📭</div>No results</div>';
    const cols = Object.keys(data[0]);
    return `
        <div class="data-table-wrap" style="margin-top:12px;">
            <table class="data-table">
                <thead><tr>${cols.map(c => `<th>${escHtml(c)}</th>`).join('')}</tr></thead>
                <tbody>${data.map(r => `<tr>${cols.map(c => `<td>${escHtml(String(r[c] ?? ''))}</td>`).join('')}</tr>`).join('')}</tbody>
            </table>
        </div>
        <div style="padding:8px 0; font-size:11px; color:var(--text-dim);">${data.length} row(s) returned</div>
    `;
}

function escHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escAttr(s: string): string {
    return s.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
