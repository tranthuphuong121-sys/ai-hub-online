// Quản lý mẫu bình chọn nhóm Zalo, nhân bản theo tuần, tự điền biến dự án/tuần, tạo hàng loạt và so sánh kết quả theo tuần.
import { all, get, J, now, run, uid } from './db.js';
import * as INT from './integrations.js';
import * as ZP from './zalo-personal.js';

export function currentWeekLabel(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `Tuần ${String(weekNo).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

export function currentDateLabel(date = new Date()) {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${date.getFullYear()}`;
}

export function extractProjectFromGroupName(groupName) {
  let s = String(groupName || '').trim();
  if (!s) return '';
  const m = s.match(/^(?:nội\s*bộ\s*đa|noi\s*bo\s*da|nb\s*đa|nb\s*da|đông\s*á|dong\s*a|đa|da|nhóm|nhom)\s*[_\-–:|]+\s*(.+)$/i);
  if (m && m[1].trim()) s = m[1].trim();
  else {
    const dash = s.match(/^[^_\-–|]{2,20}\s*[_\-–|]\s*(.+)$/);
    if (dash && dash[1].trim().length >= 3) s = dash[1].trim();
  }
  const trimmed = s.replace(/\s+(?:quyết\s*toán|quyet\s*toan|thanh\s*toán|thanh\s*toan|nghiệm\s*thu|nghiem\s*thu|bảo\s*hành|bao\s*hanh|phát\s*sinh|phat\s*sinh|công\s*nợ|cong\s*no|hồ\s*sơ|ho\s*so)(?:\s+\d{4})?$/i, '').trim();
  return trimmed || s;
}

export function fillPollPlaceholders(text, vars = {}) {
  const week = String(vars.weekLabel || currentWeekLabel()).trim();
  const group = String(vars.groupName || '').trim();
  const rawProj = String(vars.projectName || '').trim();
  const project = (rawProj && rawProj !== group) ? rawProj : (extractProjectFromGroupName(group) || rawProj);
  const dateStr = String(vars.dateLabel || currentDateLabel()).trim();
  return String(text || '')
    .replace(/\{du_an\}/gi, project)
    .replace(/\{tuan\}/gi, week)
    .replace(/\{ngay\}/gi, dateStr)
    .replace(/\{nhom\}/gi, group)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalizeOptions(options) {
  const raw = Array.isArray(options)
    ? options
    : String(options || '').split(/\r?\n/).map((s) => s.replace(/^[-•*\d.)\s]+/, '').trim());
  return [...new Set(raw.map((s) => String(s || '').trim()).filter(Boolean))].slice(0, 30);
}

const mapTemplate = (r) => r && ({
  id: r.id,
  name: r.name,
  threadId: r.thread_id || '',
  groupName: r.group_name || '',
  question: r.question,
  options: J(r.options_json, []),
  allowMultiChoices: Boolean(r.allow_multi),
  isAnonymous: Boolean(r.is_anonymous),
  allowAddNewOption: Boolean(r.allow_add_option),
  note: r.note || '',
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const mapPoll = (r) => r && ({
  id: r.id,
  templateId: r.template_id || null,
  projectName: r.project_name || '',
  weekLabel: r.week_label,
  threadId: r.thread_id,
  groupName: r.group_name || '',
  question: r.question,
  options: J(r.options_json, []),
  allowMultiChoices: Boolean(r.allow_multi),
  isAnonymous: Boolean(r.is_anonymous),
  allowAddNewOption: Boolean(r.allow_add_option),
  note: r.note || '',
  approvalId: r.approval_id,
  pollId: r.poll_id || '',
  status: r.status,
  result: J(r.result_json, null),
  totalVotes: Number(r.total_votes || 0),
  lastSyncedAt: r.last_synced_at || null,
  createdAt: r.created_at,
});

// ---------------------------------------------------------------- Mẫu bình chọn
export function listTemplates() {
  return all('SELECT * FROM zalo_poll_templates ORDER BY updated_at DESC').map(mapTemplate);
}

export function saveTemplate(input = {}) {
  const name = String(input.name || '').trim();
  const question = String(input.question || '').trim();
  const options = normalizeOptions(input.options);
  if (!name) throw new Error('Cần tên mẫu bình chọn');
  if (!question) throw new Error('Cần câu hỏi bình chọn');
  if (options.length < 2) throw new Error('Cần ít nhất 2 phương án');
  const id = String(input.id || '').trim() || uid('zpt_');
  const ts = now();
  const existing = get('SELECT id, created_at FROM zalo_poll_templates WHERE id = ?', id);
  if (existing) {
    run(`UPDATE zalo_poll_templates SET name=?, thread_id=?, group_name=?, question=?, options_json=?, allow_multi=?, is_anonymous=?, allow_add_option=?, note=?, updated_at=? WHERE id=?`,
      name, String(input.threadId || ''), String(input.groupName || ''), question, JSON.stringify(options),
      Boolean(input.allowMultiChoices), Boolean(input.isAnonymous), Boolean(input.allowAddNewOption), String(input.note || '').trim(), ts, id);
  } else {
    run(`INSERT INTO zalo_poll_templates (id, name, thread_id, group_name, question, options_json, allow_multi, is_anonymous, allow_add_option, note, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, name, String(input.threadId || ''), String(input.groupName || ''), question, JSON.stringify(options),
    Boolean(input.allowMultiChoices), Boolean(input.isAnonymous), Boolean(input.allowAddNewOption), String(input.note || '').trim(), ts, ts);
  }
  return mapTemplate(get('SELECT * FROM zalo_poll_templates WHERE id = ?', id));
}

export function deleteTemplate(id) {
  run('DELETE FROM zalo_poll_templates WHERE id = ?', String(id || ''));
  return { deleted: true };
}

// ---------------------------------------------------------------- Tạo bình chọn & ghi lịch sử
export async function createPollRequest(input = {}, reason = 'Tạo bình chọn nhóm Zalo') {
  const tpl = input.templateId ? mapTemplate(get('SELECT * FROM zalo_poll_templates WHERE id = ?', String(input.templateId))) : null;
  const weekLabel = String(input.weekLabel || currentWeekLabel()).trim();
  const threadId = String(input.threadId || tpl?.threadId || '').trim();
  let group = String(input.group || input.groupName || tpl?.groupName || '').trim();
  if (!group && threadId) {
    const matched = ZP.findGroupThread(threadId, await ZP.threads().catch(() => []));
    if (matched?.name) group = matched.name;
  }
  const rawProj = String(input.projectName ?? '').trim();
  const projectName = (rawProj && rawProj !== group) ? rawProj : (extractProjectFromGroupName(group) || rawProj);
  const rawQuestion = String(input.question || tpl?.question || '').trim();
  const rawOpts = input.options?.length ? normalizeOptions(input.options) : (tpl?.options || []);
  const rawNote = String(input.note ?? tpl?.note ?? '').trim();

  const vars = { projectName, weekLabel, groupName: group };
  const question = fillPollPlaceholders(rawQuestion, vars);
  const options = rawOpts.map((o) => fillPollPlaceholders(o, vars)).filter(Boolean);
  const note = fillPollPlaceholders(rawNote, vars);

  const allowMultiChoices = input.allowMultiChoices ?? tpl?.allowMultiChoices ?? false;
  const isAnonymous = input.isAnonymous ?? tpl?.isAnonymous ?? false;
  const allowAddNewOption = input.allowAddNewOption ?? tpl?.allowAddNewOption ?? false;

  const reqRes = await ZP.requestCreatePoll({
    threadId,
    group,
    question,
    options,
    allowMultiChoices,
    isAnonymous,
    allowAddNewOption,
    note,
  }, reason);

  const id = uid('zp_');
  run(`INSERT INTO zalo_polls (id, template_id, project_name, week_label, thread_id, group_name, question, options_json, allow_multi, is_anonymous, allow_add_option, note, approval_id, status, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  id, tpl?.id || null, projectName, weekLabel, reqRes.args.threadId, reqRes.args.groupName, reqRes.args.question,
  JSON.stringify(reqRes.args.options), Boolean(allowMultiChoices), Boolean(isAnonymous), Boolean(allowAddNewOption),
  reqRes.args.note, reqRes.approvalId, 'pending', now());

  return { ...reqRes, record: mapPoll(get('SELECT * FROM zalo_polls WHERE id = ?', id)) };
}

export async function clonePoll(sourceId, overrides = {}) {
  const src = mapPoll(get('SELECT * FROM zalo_polls WHERE id = ?', String(sourceId || '')));
  if (!src) throw new Error('Không tìm thấy bình chọn gốc để nhân bản');
  const projectName = String(overrides.projectName ?? src.projectName ?? '').trim();
  const weekLabel = String(overrides.weekLabel || currentWeekLabel()).trim();
  let question = src.question;
  let note = src.note || '';
  if (src.templateId) {
    const tpl = mapTemplate(get('SELECT * FROM zalo_poll_templates WHERE id = ?', src.templateId));
    if (tpl) {
      question = tpl.question;
      note = tpl.note || '';
    }
  } else {
    if (src.weekLabel && weekLabel !== src.weekLabel) {
      question = question.split(src.weekLabel).join(weekLabel);
      note = note.split(src.weekLabel).join(weekLabel);
    }
    if (src.projectName && projectName && projectName !== src.projectName) {
      question = question.split(src.projectName).join(projectName);
      note = note.split(src.projectName).join(projectName);
    }
  }
  return createPollRequest({
    templateId: src.templateId || undefined,
    projectName,
    weekLabel,
    threadId: overrides.threadId || src.threadId,
    groupName: overrides.groupName || src.groupName,
    question,
    options: src.options,
    allowMultiChoices: src.allowMultiChoices,
    isAnonymous: src.isAnonymous,
    allowAddNewOption: src.allowAddNewOption,
    note: overrides.note ?? note,
  }, `Nhân bản bình chọn (${weekLabel})`);
}

export async function createBatchPolls(input = {}) {
  const items = Array.isArray(input.items) ? input.items : [];
  if (!items.length) throw new Error('Cần ít nhất 1 dự án để tạo hàng loạt');
  const created = [];
  const errors = [];
  for (const item of items.slice(0, 30)) {
    try {
      const r = await createPollRequest({
        templateId: input.templateId || item.templateId,
        projectName: item.projectName,
        weekLabel: input.weekLabel || item.weekLabel || currentWeekLabel(),
        threadId: item.threadId,
        group: item.group || item.groupName,
        question: input.question,
        options: input.options,
        allowMultiChoices: input.allowMultiChoices,
        isAnonymous: input.isAnonymous,
        allowAddNewOption: input.allowAddNewOption,
        note: item.note ?? input.note,
      }, `Tạo bình chọn hàng loạt (${item.projectName || item.groupName || 'Dự án'})`);
      created.push(r.record);
    } catch (e) {
      errors.push({ projectName: item.projectName || '', group: item.group || item.threadId || '', error: e.message });
    }
  }
  return { created, errors };
}

export async function runScheduledPollJob(payload = {}) {
  const weekLabel = currentWeekLabel();
  const tpl = payload.templateId ? mapTemplate(get('SELECT * FROM zalo_poll_templates WHERE id = ?', String(payload.templateId))) : null;
  const rawQuestion = String(payload.question || tpl?.question || '').trim();
  const rawOpts = payload.options?.length ? normalizeOptions(payload.options) : (tpl?.options || []);
  const rawNote = String(payload.note ?? tpl?.note ?? '').trim();
  const allowMultiChoices = payload.allowMultiChoices ?? tpl?.allowMultiChoices ?? false;
  const isAnonymous = payload.isAnonymous ?? tpl?.isAnonymous ?? false;
  const allowAddNewOption = payload.allowAddNewOption ?? tpl?.allowAddNewOption ?? false;
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!rawQuestion || rawOpts.length < 2 || !items.length) {
    throw new Error('Lịch bình chọn Zalo thiếu câu hỏi, phương án hoặc danh sách nhóm');
  }
  if (!payload.autoSend) {
    return createBatchPolls({
      templateId: tpl?.id,
      weekLabel,
      question: rawQuestion,
      options: rawOpts,
      allowMultiChoices,
      isAnonymous,
      allowAddNewOption,
      note: rawNote,
      items,
    });
  }
  const created = [];
  const errors = [];
  for (const item of items.slice(0, 30)) {
    const group = String(item.groupName || item.group || '').trim();
    const threadId = String(item.threadId || '').trim();
    const projectName = String(item.projectName || extractProjectFromGroupName(group) || group).trim();
    const vars = { projectName, weekLabel, groupName: group };
    const question = fillPollPlaceholders(rawQuestion, vars);
    const options = rawOpts.map((o) => fillPollPlaceholders(o, vars)).filter(Boolean);
    const note = fillPollPlaceholders(item.note ?? rawNote, vars);
    try {
      const poll = await ZP.createPollNow({
        threadId,
        question,
        options,
        allowMultiChoices,
        isAnonymous,
        allowAddNewOption,
        note,
      });
      const id = uid('zp_');
      const pollId = String(poll?.poll_id || poll?.id || '').trim();
      const norm = normalizePollDetail(poll, options);
      run(`INSERT INTO zalo_polls (id, template_id, project_name, week_label, thread_id, group_name, question, options_json, allow_multi, is_anonymous, allow_add_option, note, poll_id, status, result_json, total_votes, last_synced_at, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, tpl?.id || null, projectName, weekLabel, threadId, group, question, JSON.stringify(options),
      Boolean(allowMultiChoices), Boolean(isAnonymous), Boolean(allowAddNewOption), note,
      pollId, 'active', JSON.stringify(norm), norm.totalVotes, now(), now());
      created.push(mapPoll(get('SELECT * FROM zalo_polls WHERE id = ?', id)));
    } catch (e) {
      errors.push({ threadId, groupName: group, error: e.message });
    }
  }
  return { created, errors, autoSent: true };
}

// ---------------------------------------------------------------- Kết quả & so sánh tiến độ theo tuần
export function normalizePollDetail(detail, fallbackOptions = []) {
  const rawOpts = Array.isArray(detail?.options) ? detail.options : [];
  const options = rawOpts.length
    ? rawOpts.map((o) => {
      const voters = Array.isArray(o.voters) ? o.voters.map((v) => String(v?.dName || v?.displayName || v?.name || v?.id || v)).filter(Boolean) : [];
      const votes = Number(o.votes ?? o.vote_count ?? voters.length ?? 0);
      return { content: String(o.content || o.text || ''), votes, voters };
    })
    : (fallbackOptions || []).map((c) => ({ content: String(c), votes: 0, voters: [] }));
  const totalVotes = options.reduce((s, o) => s + o.votes, 0);
  return { options, totalVotes, closed: Boolean(detail?.is_closed ?? detail?.closed) };
}

export function onPollApprovalDecided(approvalId, status, pollDetail = null) {
  const row = get('SELECT * FROM zalo_polls WHERE approval_id = ?', Number(approvalId));
  if (!row) return null;
  if (status !== 'approved') {
    run("UPDATE zalo_polls SET status = 'rejected' WHERE id = ?", row.id);
    return mapPoll(get('SELECT * FROM zalo_polls WHERE id = ?', row.id));
  }
  const pollId = String(pollDetail?.poll_id || pollDetail?.id || '').trim();
  const norm = normalizePollDetail(pollDetail, J(row.options_json, []));
  run(`UPDATE zalo_polls SET status = 'active', poll_id = ?, result_json = ?, total_votes = ?, last_synced_at = ? WHERE id = ?`,
    pollId, JSON.stringify(norm), norm.totalVotes, now(), row.id);
  return mapPoll(get('SELECT * FROM zalo_polls WHERE id = ?', row.id));
}

export function saveWeeklySnapshot(pollRow, norm, weekLabel = currentWeekLabel()) {
  if (!pollRow?.id) return;
  const ts = now();
  run(`INSERT INTO zalo_poll_snapshots (id, zalo_poll_id, project_name, group_name, week_label, total_votes, result_json, synced_at)
    VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(zalo_poll_id, week_label) DO UPDATE SET
      project_name = excluded.project_name,
      group_name = excluded.group_name,
      total_votes = excluded.total_votes,
      result_json = excluded.result_json,
      synced_at = excluded.synced_at`,
  uid('zps_'), pollRow.id, pollRow.project_name || pollRow.group_name || '', pollRow.group_name || '',
  weekLabel, Number(norm?.totalVotes || 0), JSON.stringify(norm || {}), ts);
}

export async function syncPollResult(id, fetcher = ZP.getPollDetail, weekLabel = currentWeekLabel()) {
  const row = get('SELECT * FROM zalo_polls WHERE id = ?', String(id || ''));
  if (!row) throw new Error('Không tìm thấy bình chọn');
  if (!row.poll_id) throw new Error('Bình chọn chưa được đăng lên Zalo (chưa có mã bình chọn)');
  const detail = await fetcher(row.poll_id);
  const norm = normalizePollDetail(detail, J(row.options_json, []));
  const ts = now();
  run('UPDATE zalo_polls SET result_json = ?, total_votes = ?, last_synced_at = ? WHERE id = ?',
    JSON.stringify(norm), norm.totalVotes, ts, row.id);
  saveWeeklySnapshot(row, norm, weekLabel);
  return mapPoll(get('SELECT * FROM zalo_polls WHERE id = ?', row.id));
}

export async function syncAllActivePolls(fetcher = ZP.getPollDetail) {
  const rows = all("SELECT id FROM zalo_polls WHERE status = 'active' AND poll_id IS NOT NULL AND poll_id != '' ORDER BY created_at DESC LIMIT 20");
  const synced = [];
  const errors = [];
  for (const r of rows) {
    try { synced.push(await syncPollResult(r.id, fetcher)); }
    catch (e) { errors.push({ id: r.id, error: e.message }); }
  }
  return { synced, errors };
}

export async function addOptionsToPoll(id, optionsInput) {
  const row = get('SELECT * FROM zalo_polls WHERE id = ?', String(id || ''));
  if (!row) throw new Error('Không tìm thấy bình chọn');
  if (!row.poll_id) throw new Error('Bình chọn chưa đăng lên Zalo');
  const existing = J(row.options_json, []);
  const newOpts = normalizeOptions(optionsInput).filter((o) => !existing.includes(o));
  if (!newOpts.length) throw new Error('Không có phương án mới nào khác phương án đã có');
  await ZP.addPollOptionsNow(row.poll_id, newOpts);
  const merged = [...existing, ...newOpts].slice(0, 30);
  run('UPDATE zalo_polls SET options_json = ? WHERE id = ?', JSON.stringify(merged), row.id);
  try { return await syncPollResult(row.id); } catch { return mapPoll(get('SELECT * FROM zalo_polls WHERE id = ?', row.id)); }
}

export async function recreatePollWithEdit(id, patch = {}) {
  const src = mapPoll(get('SELECT * FROM zalo_polls WHERE id = ?', String(id || '')));
  if (!src) throw new Error('Không tìm thấy bình chọn gốc');
  if (patch.lockOld !== false && src.pollId && src.status === 'active') {
    try { await ZP.lockPollNow(src.pollId); } catch {}
    run("UPDATE zalo_polls SET status = 'locked' WHERE id = ?", src.id);
  }
  const question = String(patch.question ?? src.question).trim();
  const options = patch.options !== undefined ? normalizeOptions(patch.options) : src.options;
  const note = String(patch.note ?? src.note ?? '').trim();
  return createPollRequest({
    templateId: src.templateId || undefined,
    projectName: src.projectName,
    weekLabel: String(patch.weekLabel || src.weekLabel || currentWeekLabel()).trim(),
    threadId: src.threadId,
    groupName: src.groupName,
    question,
    options,
    allowMultiChoices: patch.allowMultiChoices ?? src.allowMultiChoices,
    isAnonymous: patch.isAnonymous ?? src.isAnonymous,
    allowAddNewOption: src.allowAddNewOption,
    note,
  }, `Sửa & tạo lại bình chọn (${src.groupName || src.projectName})`);
}

export function listPolls({ projectName = '', weekLabel = '', limit = 60 } = {}) {
  const where = [];
  const args = [];
  if (projectName) { where.push('project_name = ?'); args.push(projectName); }
  if (weekLabel) { where.push('week_label = ?'); args.push(weekLabel); }
  const sql = `SELECT * FROM zalo_polls ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`;
  return all(sql, ...args, Number(limit) || 60).map(mapPoll);
}

export function compareWeeklyProgress(projectName = '') {
  const rows = listPolls({ projectName, limit: 200 });
  const snapRows = all(
    projectName
      ? 'SELECT * FROM zalo_poll_snapshots WHERE project_name = ? ORDER BY synced_at ASC'
      : 'SELECT * FROM zalo_poll_snapshots ORDER BY synced_at ASC',
    ...(projectName ? [projectName] : []),
  );
  const snapByPoll = new Map();
  for (const s of snapRows) {
    if (!snapByPoll.has(s.zalo_poll_id)) snapByPoll.set(s.zalo_poll_id, []);
    snapByPoll.get(s.zalo_poll_id).push(s);
  }
  const byProj = new Map();
  for (const p of rows) {
    const key = p.projectName || p.groupName || 'Chung';
    if (!byProj.has(key)) byProj.set(key, []);
    const snaps = snapByPoll.get(p.id);
    if (snaps?.length) {
      for (const s of snaps) {
        const res = J(s.result_json, null);
        byProj.get(key).push({
          ...p,
          weekLabel: s.week_label,
          totalVotes: Number(s.total_votes || 0),
          result: res,
          lastSyncedAt: s.synced_at,
          createdAt: s.synced_at,
        });
      }
    } else {
      byProj.get(key).push(p);
    }
  }
  const projects = [];
  for (const [name, items] of byProj.entries()) {
    const ordered = [...items].sort((a, b) => a.createdAt - b.createdAt);
    const weeks = ordered.map((p, idx) => {
      const prev = idx > 0 ? ordered[idx - 1] : null;
      const topOption = (p.result?.options || []).slice().sort((a, b) => b.votes - a.votes)[0] || null;
      return {
        id: p.id,
        weekLabel: p.weekLabel,
        groupName: p.groupName,
        question: p.question,
        status: p.status,
        totalVotes: p.totalVotes,
        deltaVotes: prev ? p.totalVotes - prev.totalVotes : null,
        topOption: topOption ? `${topOption.content} (${topOption.votes})` : '',
        options: p.result?.options || p.options.map((c) => ({ content: c, votes: 0, voters: [] })),
        lastSyncedAt: p.lastSyncedAt,
      };
    });
    projects.push({ projectName: name, weeks });
  }
  return { currentWeek: currentWeekLabel(), projects };
}

export function exportWeeklyProgressRows(projectName = '', weekLabel = '') {
  const cmp = compareWeeklyProgress(projectName);
  const statusMap = { pending: 'Chờ duyệt', active: 'Đang mở', rejected: 'Đã từ chối', locked: 'Đã khóa' };
  const rows = [['Dự án', 'Nhóm Zalo', 'Tuần', 'Câu hỏi', 'Tổng phiếu', 'Phương án nhiều phiếu nhất', 'Chi tiết kết quả', 'Trạng thái', 'Cập nhật lúc']];
  for (const pr of cmp.projects) {
    for (const w of pr.weeks) {
      if (weekLabel && w.weekLabel !== weekLabel) continue;
      const detail = (w.options || []).filter((o) => o.votes > 0).map((o) => `${o.content}: ${o.votes}`).join('; ') || 'Chưa có phiếu';
      const ts = w.lastSyncedAt ? new Date(w.lastSyncedAt).toLocaleString('vi-VN', { hour12: false }) : '—';
      rows.push([
        pr.projectName,
        w.groupName || '',
        w.weekLabel,
        w.question,
        String(w.totalVotes),
        w.topOption || '—',
        detail,
        statusMap[w.status] || w.status,
        ts,
      ]);
    }
  }
  return rows;
}

export async function pushWeeklyProgressToSheets({ urlOrId = '', spreadsheetId = '', sheetName = 'Tiến độ dự án', projectName = '', weekLabel = '', syncFirst = true, autoWrite = false } = {}) {
  const raw = String(urlOrId || spreadsheetId || '').trim();
  const idMatch = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,})/.exec(raw);
  const sid = idMatch ? idMatch[1] : raw;
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(sid)) throw new Error('Hãy nhập link hoặc mã Google Sheets hợp lệ');
  if (syncFirst) {
    await syncAllActivePolls().catch(() => {});
  }
  const rows = exportWeeklyProgressRows(projectName, weekLabel);
  if (rows.length <= 1) throw new Error('Chưa có dữ liệu bình chọn nào để đẩy lên Google Sheets');
  let tab = String(sheetName || 'Tiến độ dự án').trim().replace(/^'+|'+$/g, '') || 'Tiến độ dự án';
  try {
    const info = await INT.composioExecute('GOOGLESHEETS_GET_SHEET_NAMES', { spreadsheet_id: sid });
    const names = info?.data?.sheet_names || info?.data?.sheets || [];
    if (Array.isArray(names) && names.length) {
      const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase().trim();
      const exact = names.find((n) => n === tab) || names.find((n) => norm(n) === norm(tab));
      if (exact) {
        tab = exact;
      } else {
        const fuzzy = names.find((n) => norm(n).includes('tien do') || norm(n).includes('zalo'));
        if (fuzzy) tab = fuzzy;
        else throw new Error(`Không tìm thấy tab "${tab}" trong file Google Sheets. Các tab hiện có: ${names.join(', ')}`);
      }
    }
  } catch (e) {
    if (e.message?.includes('Không tìm thấy tab')) throw e;
  }
  if (autoWrite) {
    await INT.composioExecuteNow('GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND', {
      spreadsheetId: sid,
      range: `'${tab}'!A:I`,
      valueInputOption: 'USER_ENTERED',
      values: rows,
    });
    return { executed: true, autoWritten: true, rows: rows.length - 1, tab };
  }
  const res = INT.sheetsProposeWrite({
    action: 'append',
    spreadsheetId: sid,
    range: `'${tab}'!A:I`,
    values: rows,
    summary: `Cập nhật tiến độ bình chọn Zalo (${rows.length - 1} dòng${weekLabel ? ` - ${weekLabel}` : ''}) lên Google Sheets (${tab})`,
  });
  return { ...res, rows: rows.length - 1, tab };
}

export async function runWeeklyReportToSheetsJob(payload = {}) {
  return pushWeeklyProgressToSheets({
    urlOrId: payload.urlOrId,
    spreadsheetId: payload.spreadsheetId,
    sheetName: payload.sheetName || 'Tiến độ dự án',
    weekLabel: currentWeekLabel(),
    syncFirst: true,
    autoWrite: Boolean(payload.autoWrite),
  });
}
