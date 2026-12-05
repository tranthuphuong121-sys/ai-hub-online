// Trạng thái hoạt động THẬT của từng AI tại thời điểm hiện tại (lượt gọi đang chạy).
// Văn phòng hoạt hình chỉ di chuyển nhân vật theo dữ liệu này — không có hoạt động giả lập.
import { emit, now } from './db.js';

const LIVE = new Map(); // agentId -> [{ token, role, projectId, taskId, channel, since }]
let seq = 0;

export function begin(agentId, info) {
  const token = ++seq;
  const list = LIVE.get(agentId) || [];
  list.push({ token, ...info, since: now() });
  LIVE.set(agentId, list);
  emit('live', { agentId });
  return token;
}
export function end(agentId, token) {
  const list = (LIVE.get(agentId) || []).filter((x) => x.token !== token);
  if (list.length) LIVE.set(agentId, list); else LIVE.delete(agentId);
  emit('live', { agentId });
}
// Hoạt động mới nhất (lượt gọi bắt đầu gần nhất) của một AI.
export function current(agentId) {
  const list = LIVE.get(agentId);
  return list?.length ? list[list.length - 1] : null;
}
// Toàn bộ lượt gọi đang chạy (để menu biết mục nào đang có việc thật).
export const entries = () => [...LIVE.entries()].flatMap(([agentId, list]) => list.map((x) => ({ agentId, ...x })));
