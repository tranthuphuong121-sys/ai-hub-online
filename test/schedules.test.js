import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNextRun, createSchedule, listSchedules, updateSchedule, deleteSchedule, reassignScheduleFromChat } from '../src/schedules.js';
import { recentScheduleReportsContext } from '../src/chat.js';
import { run, now } from '../src/db.js';

test('computeNextRun tính đúng lịch hàng ngày, hàng tuần, mỗi giờ và một lần', () => {
  const base = new Date(2026, 11, 7, 10, 0, 0, 0).getTime(); // Thứ Hai 07/12/2026 10:00
  const sameDay = computeNextRun({ enabled: 1, frequency: 'daily', time_hm: '15:30' }, base);
  assert.equal(new Date(sameDay).getDate(), 7);
  assert.equal(new Date(sameDay).getHours(), 15);
  assert.equal(new Date(sameDay).getMinutes(), 30);

  const nextDay = computeNextRun({ enabled: 1, frequency: 'daily', time_hm: '07:45' }, base);
  assert.equal(new Date(nextDay).getDate(), 8);
  assert.equal(new Date(nextDay).getHours(), 7);
  assert.equal(new Date(nextDay).getMinutes(), 45);

  const weeklyWed = computeNextRun({ enabled: 1, frequency: 'weekly', time_hm: '08:00', days_of_week: '3' }, base);
  assert.equal(new Date(weeklyWed).getDay(), 3); // Thứ Tư

  const hourly = computeNextRun({ enabled: 1, frequency: 'hourly' }, base);
  assert.equal(new Date(hourly).getHours(), 11);
  assert.equal(new Date(hourly).getMinutes(), 0);

  const onceFuture = computeNextRun({ enabled: 1, frequency: 'once', run_date: '2026-12-08', time_hm: '09:15' }, base);
  assert.equal(new Date(onceFuture).getDate(), 8);
  assert.equal(computeNextRun({ enabled: 1, frequency: 'once', run_date: '2026-12-07', time_hm: '09:00' }, base), null);
});

test('CRUD tác vụ định kỳ: tạo, bật/tắt, sửa giờ và xóa sạch', () => {
  let created;
  try {
    created = createSchedule({
      title: 'Kiểm thử lịch sáng',
      prompt: 'Báo cáo ngắn buổi sáng',
      frequency: 'daily',
      time_hm: '07:45',
      target: 'chat',
    });
    assert.ok(created.id.startsWith('sc_'));
    assert.equal(created.enabled, true);
    assert.ok(created.next_run_at > Date.now());
    assert.ok(listSchedules().some((s) => s.id === created.id));

    const paused = updateSchedule(created.id, { enabled: false });
    assert.equal(paused.enabled, false);
    assert.equal(paused.next_run_at, null);

    const resumed = updateSchedule(created.id, { enabled: true, time_hm: '08:30' });
    assert.equal(resumed.enabled, true);
    assert.equal(resumed.time_hm, '08:30');
    assert.ok(resumed.next_run_at > Date.now());
  } finally {
    if (created?.id) deleteSchedule(created.id);
  }
});

test('Các lịch hẹn cùng tên/nội dung dùng chung 1 hội thoại chat duy nhất', () => {
  let first;
  let second;
  try {
    first = createSchedule({
      title: 'Báo cáo công nợ định kỳ Test',
      prompt: 'Kiểm tra công nợ buổi sáng',
      frequency: 'daily',
      time_hm: '08:00',
      target: 'chat',
    });
    second = createSchedule({
      title: '  báo cáo công nợ định kỳ test ',
      prompt: 'Kiểm tra công nợ buổi chiều',
      frequency: 'daily',
      time_hm: '13:30',
      target: 'chat',
    });
    assert.ok(first.channel.startsWith('thread:'));
    assert.equal(second.channel, first.channel);
  } finally {
    if (second?.id) deleteSchedule(second.id);
    if (first?.id) deleteSchedule(first.id);
  }
});

test('recentScheduleReportsContext tự nối báo cáo 16:45 từ lịch hẹn khác sang ca 08:00', () => {
  const ts = now();
  const chan1645 = 'thread:sched_test_1645';
  const chan0800 = 'thread:sched_test_0800';
  try {
    run('INSERT OR REPLACE INTO chat_threads (id, title, created_at, updated_at) VALUES (?,?,?,?)',
      'sched_test_1645', '[Lịch hẹn] Tổng kết cuối ngày', ts, ts);
    run('INSERT INTO chats (channel, author, content, meta, created_at) VALUES (?,?,?,?,?)',
      chan1645, 'claude', 'Báo cáo tổng kết 16:45 hôm qua: còn tồn 2 hồ sơ thanh toán KAS Phúc Điền và Đông Á cần xử lý sáng mai.', '{}', ts);

    const ctx = recentScheduleReportsContext(chan0800, 'Lập kế hoạch sáng 08:00', { via: 'schedule' });
    assert.ok(ctx.includes('Tổng kết cuối ngày'));
    assert.ok(ctx.includes('KAS Phúc Điền'));
  } finally {
    run('DELETE FROM chats WHERE channel = ?', chan1645);
    run('DELETE FROM chat_threads WHERE id = ?', 'sched_test_1645');
  }
});

test('reassignScheduleFromChat đổi AI phụ trách cho lịch hẹn ngay trong Chat', () => {
  let sc;
  try {
    sc = createSchedule({ title: 'Kiểm thử đổi AI lịch', prompt: 'Báo cáo ngắn', frequency: 'daily', time_hm: '09:00', target: 'chat' });
    const fakeAgents = [{ id: 'chatgpt', name: 'ChatGPT (Codex CLI)' }, { id: 'claude', name: 'Claude (Claude Code CLI)' }];
    const r1 = reassignScheduleFromChat('chuyển lịch kiểm thử đổi AI lịch sang @chatgpt', fakeAgents);
    assert.equal(r1.ok, true);
    assert.equal(r1.agentId, 'chatgpt');
    const r2 = reassignScheduleFromChat('trả lịch kiểm thử đổi AI lịch về tự động', fakeAgents);
    assert.equal(r2.ok, true);
    assert.equal(r2.agentId, '');
  } finally {
    if (sc?.id) deleteSchedule(sc.id);
  }
});
