import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNextRun, createSchedule, listSchedules, updateSchedule, deleteSchedule } from '../src/schedules.js';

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
