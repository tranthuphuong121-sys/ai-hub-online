import { statSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

// Match config.js without importing its directory-creation side effects.
const scriptPath = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(scriptPath), '..');
const defaultDbPath = () => path.join(path.resolve(process.env.AIHUB_DATA || path.join(ROOT, 'data')), 'aihub.db');

const historySql = `SELECT c.*, w.project_id work_project_id FROM
    (SELECT * FROM chats WHERE channel = ? ORDER BY id DESC LIMIT ?) c
    LEFT JOIN chat_work_orders w ON w.message_id = c.id ORDER BY c.id`;
const historyWithoutOrdersSql = `SELECT c.* FROM
    (SELECT * FROM chats WHERE channel = ? ORDER BY id DESC LIMIT ?) c ORDER BY c.id`;
const searchSql = `SELECT id, author, content, created_at, meta FROM chats
    WHERE channel = ? AND id < ? AND author <> 'system'
      AND coalesce(json_extract(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.workspaceId'), '') = ?
      AND content LIKE ? ESCAPE char(92)
    ORDER BY id DESC LIMIT 21`;
const searchPattern = '%aihub-benchmark-no-match-8a46%';

function measure(query, runs) {
  for (let i = 0; i < 3; i++) query();
  const samples = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    query();
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return {
    p50Ms: samples[Math.ceil(runs * 0.5) - 1],
    p95Ms: samples[Math.ceil(runs * 0.95) - 1],
    maxMs: samples.at(-1),
  };
}

export function benchmarkHistory({ dbPath = defaultDbPath(), runs = 50, channel } = {}) {
  if (!Number.isSafeInteger(runs) || runs < 1) throw new Error('--runs phải là số nguyên dương');
  const p = path.resolve(dbPath);
  const db = new DatabaseSync(p, { readOnly: true });
  try {
    db.exec('BEGIN');
    const measuredAt = new Date().toISOString();
    const { size: dbBytes } = statSync(p);
    const walBytes = statSync(p + '-wal', { throwIfNoEntry: false })?.size ?? 0;
    const { count: totalChats } = db.prepare('SELECT COUNT(*) AS count FROM chats').get();
    const chatsPerChannel = db.prepare(
      'SELECT channel, COUNT(*) AS count FROM chats GROUP BY channel ORDER BY count DESC, channel LIMIT 5'
    ).all().map(({ channel, count }) => ({ channel, count }));
    const measuredChannel = channel ?? chatsPerChannel[0]?.channel ?? 'general';
    const hasOrders = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'chat_work_orders'").get();
    const pageSql = hasOrders ? historySql : historyWithoutOrdersSql;
    const historyPage200 = measure(() => db.prepare(pageSql).all(measuredChannel, 200), runs);
    const { p50Ms, p95Ms } = measure(
      () => db.prepare(searchSql).all(measuredChannel, Number.MAX_SAFE_INTEGER, '', searchPattern), runs
    );
    return {
      nodeVersion: process.version,
      dbPath: p,
      dbBytes,
      walBytes,
      totalChats,
      chatsPerChannel,
      channel: measuredChannel,
      historyPage200,
      searchPage20: { p50Ms, p95Ms },
      runs,
      measuredAt,
      ...(!hasOrders && { note: 'Thiếu bảng chat_work_orders, đã đo lịch sử với câu SQL bỏ JOIN.' }),
    };
  } finally {
    db.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  try {
    const { values } = parseArgs({
      options: { db: { type: 'string' }, runs: { type: 'string' }, channel: { type: 'string' } },
    });
    const result = benchmarkHistory({
      dbPath: values.db,
      runs: values.runs === undefined ? undefined : Number(values.runs),
      channel: values.channel,
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(`Không thể đo lịch sử: ${error.message}`);
    process.exitCode = 1;
  }
}
