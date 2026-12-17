// Webhook nhận sự kiện từ phần mềm nội bộ (Đông Á Hồ sơ, ERP, n8n, Make…) để đội AI tự xử lý và báo lại.
import crypto from 'node:crypto';
import { readSecrets, writeSecret } from './config.js';
import { get, run, now, audit, emit } from './db.js';
import * as CHAT from './chat.js';
import * as TG from './telegram.js';
import * as WF from './workflow-engine.js';

export function getOrCreateSecret() {
  const cur = readSecrets().WEBHOOK_SECRET;
  if (cur) return cur;
  const fresh = `wh_${crypto.randomBytes(16).toString('hex')}`;
  writeSecret('WEBHOOK_SECRET', fresh);
  return fresh;
}

export function rotateSecret() {
  const fresh = `wh_${crypto.randomBytes(16).toString('hex')}`;
  writeSecret('WEBHOOK_SECRET', fresh);
  audit(null, null, 'user', 'webhook.rotate', {});
  return fresh;
}

export function verifySecret(provided) {
  const expected = readSecrets().WEBHOOK_SECRET;
  if (!expected || !provided) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function handleInbound(body = {}) {
  const source = String(body.source || 'noi-bo').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'noi-bo';
  const title = String(body.title || `Thông báo từ ${source}`).trim().slice(0, 140);
  const message = String(body.message || body.content || body.text || '').trim();
  const extra = body.data ? `\n\nDữ liệu kèm theo:\n${typeof body.data === 'string' ? body.data : JSON.stringify(body.data, null, 2)}` : '';
  const fullText = `[Webhook: ${title}]\n${message}${extra}`.trim().slice(0, 12000);
  if (!message && !body.data) throw new Error('Thiếu nội dung message hoặc data');

  const threadId = `wh_${source}`;
  const channel = `thread:${threadId}`;
  const ts = now();
  if (!get('SELECT 1 FROM chat_threads WHERE id = ?', threadId)) {
    run('INSERT INTO chat_threads (id, title, created_at, updated_at) VALUES (?,?,?,?)', threadId, `[Webhook] ${source}`, ts, ts);
    emit('chat_threads', { id: threadId });
  }
  const autoAsk = body.autoAsk !== false;
  let result = null;
  if (autoAsk) {
    result = CHAT.send(channel, fullText, { via: 'webhook', webhookSource: source, webhookTitle: title }, { agentId: body.agentId || undefined });
  } else {
    const id = CHAT.post(channel, 'system', fullText, { via: 'webhook', webhookSource: source, webhookTitle: title });
    result = { ok: true, id };
  }
  TG.notifyOwner(`📥 [Webhook: ${source}] ${title}\n${message.slice(0, 500)}`).catch(() => {});
  WF.triggerEvent(body.event || 'webhook.inbound', { source, title, message, data: body.data || null }).catch(() => {});
  audit(null, null, 'system', 'webhook.inbound', { source, title, autoAsk });
  return { ok: true, channel, messageId: result?.id || null, autoAsk };
}
