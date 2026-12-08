// Kết nối phần mềm kế toán Augges 2026:
//   Cách 1: Kết nối trực tiếp SQL Server (chỉ đọc) qua .NET SqlClient sẵn có trên Windows.
//   Cách 2: Quét thư mục xuất Excel/CSV từ Augges hoặc tải tệp Excel trực tiếp lên mục Báo cáo.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_DIR } from './config.js';
import { get, run, now, audit, emit } from './db.js';
import { extractRowsFromBuffer } from './file-extract.js';

const execFileAsync = promisify(execFile);
const CFG_KEY = 'augges_config';
const SNAP_KEY = 'augges_snapshot';
const DEFAULT_APP_DIR = 'F:\\SETUP\\Augges 2026\\Augges2026\\Augges2026';

function loadRawConfig() {
  const row = get('SELECT value FROM settings WHERE key = ?', CFG_KEY);
  try { return row ? JSON.parse(row.value) : {}; } catch { return {}; }
}

export function getConfig(maskSecret = true) {
  const c = loadRawConfig();
  const base = {
    appDir: c.appDir || DEFAULT_APP_DIR,
    sqlServer: c.sqlServer || '',
    database: c.database || 'Augges2026',
    username: c.username || '',
    exportDir: c.exportDir || '',
    hasPassword: !!c.password,
  };
  return maskSecret ? base : { ...base, password: c.password || '' };
}

export function saveConfig(patch = {}) {
  const cur = loadRawConfig();
  const next = {
    appDir: patch.appDir !== undefined ? String(patch.appDir).trim() : (cur.appDir || DEFAULT_APP_DIR),
    sqlServer: patch.sqlServer !== undefined ? String(patch.sqlServer).trim() : (cur.sqlServer || ''),
    database: patch.database !== undefined ? String(patch.database).trim() : (cur.database || 'Augges2026'),
    username: patch.username !== undefined ? String(patch.username).trim() : (cur.username || ''),
    password: patch.password !== undefined && patch.password !== '' ? String(patch.password) : (patch.clearPassword ? '' : (cur.password || '')),
    exportDir: patch.exportDir !== undefined ? String(patch.exportDir).trim() : (cur.exportDir || ''),
  };
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', CFG_KEY, JSON.stringify(next));
  audit(null, null, 'user', 'augges.config', { sqlServer: next.sqlServer, database: next.database, exportDir: next.exportDir });
  emit('augges', { action: 'config' });
  return getConfig(true);
}

export function getSnapshot() {
  const row = get('SELECT value FROM settings WHERE key = ?', SNAP_KEY);
  try { return row ? JSON.parse(row.value) : null; } catch { return null; }
}

function saveSnapshot(snap) {
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', SNAP_KEY, JSON.stringify(snap));
  emit('augges', { action: 'sync', source: snap.source });
  return snap;
}

// Chuyển chuỗi số Việt Nam / kế toán sang Number
export function parseMoney(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const s = String(val || '').trim().replace(/\s+/g, '');
  if (!s) return 0;
  // Loại bỏ ký hiệu tiền tệ, giữ dấu âm và dấu phân cách
  const cleaned = s.replace(/[^\d.,-]/g, '');
  if (!cleaned || cleaned === '-') return 0;
  // Nếu có cả dấu chấm và dấu phẩy: xác định dấu thập phân là dấu đứng sau cùng
  const lastDot = cleaned.lastIndexOf('.');
  const lastComma = cleaned.lastIndexOf(',');
  let norm = cleaned;
  if (lastDot > -1 && lastComma > -1) {
    norm = lastDot > lastComma ? cleaned.replace(/,/g, '') : cleaned.replace(/\./g, '').replace(',', '.');
  } else if (lastComma > -1) {
    const parts = cleaned.split(',');
    norm = parts.length === 2 && parts[1].length <= 2 ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '');
  } else if (lastDot > -1) {
    const parts = cleaned.split('.');
    norm = parts.length === 2 && parts[1].length <= 2 ? cleaned : cleaned.replace(/\./g, '');
  }
  const n = Number(norm);
  return Number.isFinite(n) ? n : 0;
}

// Phân tích các bảng Excel/CSV xuất từ phần mềm kế toán Augges thành KPI & bảng xem trước
export function parseAccountingTables(reports = []) {
  const kpis = {
    revenue: 0,
    expense: 0,
    receivable: 0,
    payable: 0,
    cashBank: 0,
    totalRows: 0,
    reportCount: reports.length,
  };
  const parsedReports = [];
  for (const rep of reports) {
    const rows = Array.isArray(rep.rows) ? rep.rows : [];
    kpis.totalRows += rows.length;
    // Tìm dòng tiêu đề có chứa từ khóa kế toán
    let headerIdx = rows.findIndex((r) => r.some((c) => /tài khoản|số hiệu|mã tk|diễn giải|đối tượng|khách hàng|dư nợ|dư có|phát sinh|thành tiền|số tiền/i.test(String(c || ''))));
    if (headerIdx < 0) headerIdx = 0;
    const headers = (rows[headerIdx] || []).map((c) => String(c || '').trim());
    const dataRows = rows.slice(headerIdx + 1).filter((r) => r.some((c) => String(c || '').trim()));

    const findCol = (re) => headers.findIndex((h) => re.test(h));
    const tkCol = findCol(/^(tk|mã tk|số hiệu|tài khoản|tk nợ|tk có)/i);
    const descCol = findCol(/tên|diễn giải|nội dung|chỉ tiêu|đối tượng|khách hàng/i);
    const amountCol = findCol(/dư cuối|số tiền|thành tiền|phát sinh|tổng cộng|số dư|giá trị/i);
    const debitCol = findCol(/dư nợ|phát sinh nợ|^nợ$/i);
    const creditCol = findCol(/dư có|phát sinh có|^có$/i);

    let fileTotal = 0;
    for (const r of dataRows) {
      const tk = tkCol >= 0 ? String(r[tkCol] || '').trim() : '';
      const desc = descCol >= 0 ? String(r[descCol] || '').trim() : r.join(' ');
      const joined = `${tk} ${desc}`;
      const amt = Math.max(
        Math.abs(amountCol >= 0 ? parseMoney(r[amountCol]) : 0),
        Math.abs(debitCol >= 0 ? parseMoney(r[debitCol]) : 0),
        Math.abs(creditCol >= 0 ? parseMoney(r[creditCol]) : 0),
      );
      if (/tổng cộng|cộng phát sinh/i.test(joined)) {
        if (amt > fileTotal) fileTotal = amt;
        continue;
      }
      if (!amt) continue;
      if (/^11[12]\b|tiền mặt|tiền gửi ngân hàng/i.test(joined)) kpis.cashBank += amt;
      else if (/^131\b|phải thu khách hàng/i.test(joined)) kpis.receivable += amt;
      else if (/^331\b|phải trả người bán|phải trả nhà cung cấp/i.test(joined)) kpis.payable += amt;
      else if (/^511\b|doanh thu bán hàng|doanh thu thuần/i.test(joined)) kpis.revenue += amt;
      else if (/^6(32|41|42)\b|giá vốn|chi phí quản lý|chi phí bán hàng/i.test(joined)) kpis.expense += amt;
    }

    parsedReports.push({
      filename: rep.filename,
      sheetName: rep.sheetName || 'Sheet1',
      mtime: rep.mtime || now(),
      rowCount: dataRows.length,
      fileTotal,
      headers: headers.slice(0, 10),
      preview: dataRows.slice(0, 30).map((r) => r.slice(0, 10)),
    });
  }
  return { kpis, reports: parsedReports };
}

// Cách 2: Quét thư mục chứa các tệp Excel/CSV xuất từ Augges 2026
export function scanExcelFolder(dirOverride = '') {
  const cfg = getConfig(true);
  const targetDir = String(dirOverride || cfg.exportDir || '').trim();
  if (!targetDir) throw new Error('Chưa cấu hình thư mục xuất báo cáo Excel của Augges (vào Kết nối → Augges 2026 để nhập đường dẫn)');
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    throw new Error(`Không tìm thấy thư mục: ${targetDir}`);
  }
  const files = fs.readdirSync(targetDir, { withFileTypes: true })
    .filter((d) => d.isFile() && /\.(xlsx|csv|tsv)$/i.test(d.name) && !d.name.startsWith('~$'))
    .map((d) => {
      const full = path.join(targetDir, d.name);
      const st = fs.statSync(full);
      return { name: d.name, full, mtime: st.mtimeMs, size: st.size };
    })
    .filter((f) => f.size > 0 && f.size <= 15_000_000)
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, 15);

  const rawReports = [];
  for (const f of files) {
    try {
      const buf = fs.readFileSync(f.full);
      const extracted = extractRowsFromBuffer(f.name, buf, 500);
      if (extracted.rows.length) {
        rawReports.push({ filename: f.name, sheetName: extracted.sheetName, mtime: f.mtime, rows: extracted.rows });
      }
    } catch {}
  }
  const { kpis, reports } = parseAccountingTables(rawReports);
  const snap = {
    source: 'excel_folder',
    folder: targetDir,
    syncedAt: now(),
    kpis,
    reports,
    sqlTables: [],
  };
  audit(null, null, 'user', 'augges.scan_folder', { folder: targetDir, count: reports.length });
  return saveSnapshot(snap);
}

// Cách 2b: Tải trực tiếp 1 tệp Excel/CSV xuất từ Augges lên mục Báo cáo
export function uploadExcelReport(filename, base64) {
  const name = path.basename(String(filename || '').trim());
  if (!name || !/\.(xlsx|csv|tsv)$/i.test(name)) throw new Error('Chỉ hỗ trợ tệp Excel (.xlsx) hoặc CSV (.csv) xuất từ Augges');
  const buf = Buffer.from(String(base64 || ''), 'base64');
  if (!buf.length || buf.length > 15_000_000) throw new Error('Tệp rỗng hoặc vượt quá 15MB');
  const dir = path.join(DATA_DIR, 'augges', 'reports');
  fs.mkdirSync(dir, { recursive: true });
  const saved = path.join(dir, `${Date.now()}-${name.replace(/[^\w.\-\u00C0-\u024F\u1E00-\u1EFF]/g, '_')}`);
  fs.writeFileSync(saved, buf);

  const extracted = extractRowsFromBuffer(name, buf, 500);
  if (!extracted.rows.length) throw new Error('Không đọc được dòng dữ liệu nào trong tệp Excel');

  const prev = getSnapshot();
  const prevReports = Array.isArray(prev?.reports) ? prev.reports.filter((r) => r.filename !== name).slice(0, 14) : [];
  const { kpis, reports } = parseAccountingTables([{ filename: name, sheetName: extracted.sheetName, mtime: now(), rows: extracted.rows }]);
  // Gộp với các báo cáo đã tải trước đó
  const merged = [...reports, ...prevReports];
  const mergedKpis = {
    revenue: kpis.revenue || prev?.kpis?.revenue || 0,
    expense: kpis.expense || prev?.kpis?.expense || 0,
    receivable: kpis.receivable || prev?.kpis?.receivable || 0,
    payable: kpis.payable || prev?.kpis?.payable || 0,
    cashBank: kpis.cashBank || prev?.kpis?.cashBank || 0,
    totalRows: merged.reduce((s, r) => s + (r.rowCount || 0), 0),
    reportCount: merged.length,
  };
  const snap = {
    source: 'excel_upload',
    folder: prev?.folder || '',
    syncedAt: now(),
    kpis: mergedKpis,
    reports: merged,
    sqlTables: prev?.sqlTables || [],
  };
  audit(null, null, 'user', 'augges.upload', { filename: name, rows: extracted.rows.length });
  return saveSnapshot(snap);
}

// Cách 1: Thực thi truy vấn chỉ đọc tới SQL Server của Augges 2026 qua PowerShell .NET SqlClient
async function runSqlPowerShell(scriptBody, timeoutMs = 20000) {
  if (process.platform !== 'win32') throw new Error('Kết nối SQL Server trực tiếp chỉ hỗ trợ trên Windows');
  const cfg = getConfig(false);
  if (!cfg.sqlServer || !cfg.database) throw new Error('Chưa nhập địa chỉ máy chủ SQL Server và tên Database Augges');

  const env = {
    ...process.env,
    PYTHONUTF8: '1',
    AUGGES_SQL_SERVER: cfg.sqlServer,
    AUGGES_SQL_DB: cfg.database,
    AUGGES_SQL_USER: cfg.username || '',
    AUGGES_SQL_PASS: cfg.password || '',
  };
  const ps = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$b = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
$b['Data Source'] = $env:AUGGES_SQL_SERVER
$b['Initial Catalog'] = $env:AUGGES_SQL_DB
$b['Connect Timeout'] = 10
$b['ApplicationIntent'] = 'ReadOnly'
$b['TrustServerCertificate'] = $true
if ([string]::IsNullOrWhiteSpace($env:AUGGES_SQL_USER)) {
  $b['Integrated Security'] = $true
} else {
  $b['User ID'] = $env:AUGGES_SQL_USER
  $b['Password'] = $env:AUGGES_SQL_PASS
}
$conn = New-Object System.Data.SqlClient.SqlConnection($b.ConnectionString)
$conn.Open()
try {
${scriptBody}
} finally {
  $conn.Close()
}
`;
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      env,
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    const trimmed = String(stdout || '').trim();
    return trimmed ? JSON.parse(trimmed) : {};
  } catch (e) {
    const msg = String(e.stderr || e.message || 'Lỗi kết nối SQL Server').replace(/\r?\n/g, ' ').trim();
    throw new Error(`Không kết nối được SQL Server Augges (${cfg.sqlServer}/${cfg.database}): ${msg.slice(0, 320)}`);
  }
}

export async function testSqlConnection() {
  const data = await runSqlPowerShell(`
$cmd = $conn.CreateCommand()
$cmd.CommandText = "SELECT DB_NAME() AS db, @@SERVERNAME AS srv, (SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE='BASE TABLE') AS tables"
$r = $cmd.ExecuteReader()
$out = @{}
if ($r.Read()) {
  $out.db = [string]$r['db']
  $out.server = [string]$r['srv']
  $out.tables = [int]$r['tables']
}
$r.Close()
$out | ConvertTo-Json -Compress
`);
  return { ok: true, ...data };
}

export async function syncFromSql() {
  const data = await runSqlPowerShell(`
$res = @{ tables = @(); reports = @(); kpis = @{ revenue = 0; expense = 0; receivable = 0; payable = 0; cashBank = 0; totalRows = 0; reportCount = 0 } }
$cmd = $conn.CreateCommand()
$cmd.CommandText = @"
SELECT TOP 40 t.name AS tbl, SUM(p.rows) AS row_cnt
FROM sys.tables t
JOIN sys.partitions p ON t.object_id = p.object_id AND p.index_id IN (0,1)
GROUP BY t.name
HAVING SUM(p.rows) > 0
ORDER BY SUM(p.rows) DESC
"@
$da = New-Object System.Data.SqlClient.SqlDataAdapter($cmd)
$dt = New-Object System.Data.DataTable
[void]$da.Fill($dt)
foreach ($row in $dt.Rows) {
  $res.tables += @{ name = [string]$row['tbl']; rows = [int64]$row['row_cnt'] }
}
# Thử đọc tự động bảng số dư / phát sinh tiêu chuẩn của Augges (SlPs / SlCt / SdTk / DmTk / CtPs)
$candidates = @('SlPs', 'SlCt', 'CtPs', 'SdTk', 'SdDt', 'DmTk', 'DmDt')
foreach ($cand in $candidates) {
  $hit = $res.tables | Where-Object { $_.name -ieq $cand } | Select-Object -First 1
  if ($null -eq $hit) { continue }
  try {
    $q = $conn.CreateCommand()
    $q.CommandText = "SELECT TOP 30 * FROM [$($hit.name)]"
    $qda = New-Object System.Data.SqlClient.SqlDataAdapter($q)
    $qdt = New-Object System.Data.DataTable
    [void]$qda.Fill($qdt)
    $cols = @()
    foreach ($c in $qdt.Columns) { if ($cols.Count -lt 10) { $cols += [string]$c.ColumnName } }
    $rows = @()
    foreach ($r in $qdt.Rows) {
      $arr = @()
      foreach ($cn in $cols) {
        $v = $r[$cn]
        if ($v -is [System.DBNull] -or $null -eq $v) { $arr += '' } else { $arr += [string]$v }
      }
      $rows += ,$arr
    }
    $res.reports += @{ filename = "SQL: $($hit.name)"; sheetName = $hit.name; rowCount = [int]$hit.rows; headers = $cols; preview = $rows }
  } catch {}
}
$res.kpis.reportCount = $res.reports.Count
$res.kpis.totalRows = ($res.tables | Measure-Object -Property rows -Sum).Sum
$res | ConvertTo-Json -Depth 6 -Compress
`, 25000);

  const prev = getSnapshot();
  const snap = {
    source: 'sql',
    folder: prev?.folder || '',
    syncedAt: now(),
    kpis: data.kpis || { revenue: 0, expense: 0, receivable: 0, payable: 0, cashBank: 0, totalRows: 0, reportCount: 0 },
    reports: Array.isArray(data.reports) ? data.reports : [],
    sqlTables: Array.isArray(data.tables) ? data.tables : [],
  };
  audit(null, null, 'user', 'augges.sync_sql', { tables: snap.sqlTables.length, reports: snap.reports.length });
  return saveSnapshot(snap);
}

// Bơm tóm tắt dữ liệu Augges mới nhất vào Chat khi người dùng hỏi về kế toán / Augges
export function auggesChatContext(text = '') {
  if (!/augges|phần mềm kế toán|sổ quỹ|bảng cân đối|công nợ kế toán|báo cáo kế toán/i.test(String(text || ''))) return '';
  const snap = getSnapshot();
  if (!snap) return '';
  const k = snap.kpis || {};
  const lines = [
    `\n[DỮ LIỆU PHẦN MỀM KẾ TOÁN AUGGES 2026 — đồng bộ lúc ${new Date(snap.syncedAt).toLocaleString('vi-VN')}]`,
    `Nguồn: ${snap.source === 'sql' ? 'SQL Server Augges' : snap.folder || 'Tệp Excel xuất từ Augges'} · ${snap.reports?.length || 0} bảng báo cáo`,
  ];
  if (k.revenue) lines.push(`- Doanh thu (TK 511): ${k.revenue.toLocaleString('vi-VN')} đ`);
  if (k.expense) lines.push(`- Chi phí (TK 632/641/642): ${k.expense.toLocaleString('vi-VN')} đ`);
  if (k.receivable) lines.push(`- Công nợ phải thu (TK 131): ${k.receivable.toLocaleString('vi-VN')} đ`);
  if (k.payable) lines.push(`- Công nợ phải trả (TK 331): ${k.payable.toLocaleString('vi-VN')} đ`);
  if (k.cashBank) lines.push(`- Tiền mặt & ngân hàng (TK 111/112): ${k.cashBank.toLocaleString('vi-VN')} đ`);
  for (const rep of (snap.reports || []).slice(0, 3)) {
    lines.push(`\nBảng "${rep.filename}" (${rep.rowCount} dòng):`);
    if (rep.headers?.length) lines.push(rep.headers.join(' | '));
    for (const r of (rep.preview || []).slice(0, 10)) lines.push(r.join(' | '));
  }
  return `\n${lines.join('\n')}\n`;
}
