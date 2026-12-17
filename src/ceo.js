// Mây CEO – AI điều phối trung tâm: tiếp nhận yêu cầu, phân tích độ phức tạp, chọn phòng ban & nhân sự phù hợp,
// định tuyến AI qua Model Router (không huy động thừa cho việc đơn giản), ước tính chi phí và tổng hợp kết quả.
import { audit, getSettings } from './db.js';
import * as DEPT from './departments.js';
import { routeAgent } from './model-router.js';
import { listSkills } from './skills.js';

const normVi = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

const COMPLEX_HINTS = /\b(xay dung|phat trien|he thong|ung dung|kien truc|da phong ban|nhieu buoc|toan bo|tu dau den cuoi|roadmap|du an|android|apk)\b/i;
const ROLE_MATCHERS = [
  { roleId: 'role_acc', re: /\b(ke toan|so sach|bao cao tai chinh|augges|hach toan)\b/i },
  { roleId: 'role_debt', re: /\b(cong no|phai thu|phai tra|tien ve)\b/i },
  { roleId: 'role_pay', re: /\b(ho so thanh toan|quyet toan|tam ung|nghiem thu dot|hstt)\b/i },
  { roleId: 'role_bank', re: /\b(bao lanh|giai toa|ngan hang|bidv)\b/i },
  { roleId: 'role_ocr', re: /\b(ocr|hoa don|unc|pdf|anh chup)\b/i },
  { roleId: 'role_sheets', re: /\b(google sheet|sheets|excel|xlsx|bang ke)\b/i },
  { roleId: 'role_gas', re: /\b(apps script|gas|macro google)\b/i },
  { roleId: 'role_android', re: /\b(android|apk|gradle|kotlin)\b/i },
  { roleId: 'role_fe', re: /\b(giao dien|frontend|web|css|html|ui|ux|responsive)\b/i },
  { roleId: 'role_be', re: /\b(backend|api|server|database|sqlite|sql)\b/i },
  { roleId: 'role_qa', re: /\b(kiem thu|test|qa|loi|bug)\b/i },
  { roleId: 'role_sec', re: /\b(bao mat|security|phan quyen|token)\b/i },
  { roleId: 'role_research', re: /\b(tra cuu|tim kiem|nghien cuu|seo|luat|thue)\b/i },
  { roleId: 'role_docs', re: /\b(tai lieu|huong dan|bien ban|bao cao|docx)\b/i },
];

export function analyzeRequest(goal, opts = {}) {
  const text = String(goal || '').trim();
  if (!text) throw new Error('Cần nội dung yêu cầu cho Mây CEO');
  const norm = normVi(text);
  const allRoles = DEPT.listRoles().filter((r) => r.enabled);
  const roleMap = new Map(allRoles.map((r) => [r.id, r]));

  const matchedRoles = [];
  for (const m of ROLE_MATCHERS) {
    if (m.re.test(norm) && roleMap.has(m.roleId)) {
      matchedRoles.push(roleMap.get(m.roleId));
    }
  }
  if (!matchedRoles.length) {
    matchedRoles.push(roleMap.get('role_ba') || roleMap.get('role_ceo') || allRoles[0]);
  }

  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const isComplex = COMPLEX_HINTS.test(norm) || matchedRoles.length >= 3 || wordCount > 45;
  const complexity = isComplex ? 'complex' : (matchedRoles.length === 2 ? 'medium' : 'simple');

  // Việc đơn giản: chỉ chọn 1 nhân sự phù hợp nhất để tiết kiệm token và tăng tốc độ.
  const selectedRoles = complexity === 'simple'
    ? [matchedRoles[0]]
    : matchedRoles.slice(0, 4);

  const tasks = selectedRoles.map((role, idx) => {
    const routed = routeAgent({
      requiredSkills: role.specialties || {},
      preferredAgentId: role.agentId,
      allowApi: opts.allowApi !== false,
      allowManual: false,
      preferLocal: opts.preferLocal || false,
    });
    return {
      step: idx + 1,
      roleId: role.id,
      roleName: role.name,
      roleTitle: role.title,
      departmentId: role.departmentId,
      mode: complexity === 'complex' && idx > 0 ? 'parallel' : 'single',
      agentId: routed.agent?.id || '',
      agentName: routed.agent?.name || '(chưa có AI kết nối)',
      routeReason: routed.reason,
      estimatedCostUsd: routed.agent?.kind === 'api' ? 0.02 : 0,
    };
  });

  // Nếu là việc phức tạp, bổ sung bước kiểm soát chất lượng độc lập (QA / Phản biện) bằng AI khác
  if (complexity === 'complex' && tasks.length >= 1) {
    const qaRole = roleMap.get('role_qa') || roleMap.get('role_critic');
    if (qaRole) {
      const qaRoute = routeAgent({
        requiredSkills: qaRole.specialties || { testing: 5, logic: 4 },
        preferredAgentId: qaRole.agentId,
        exclude: tasks[0].agentId ? [tasks[0].agentId] : [],
        allowApi: opts.allowApi !== false,
        allowManual: false,
      });
      tasks.push({
        step: tasks.length + 1,
        roleId: qaRole.id,
        roleName: qaRole.name,
        roleTitle: qaRole.title,
        departmentId: qaRole.departmentId,
        mode: 'review',
        dependsOn: tasks.map((t) => t.step),
        agentId: qaRoute.agent?.id || '',
        agentName: qaRoute.agent?.name || '(người dùng kiểm tra)',
        routeReason: 'Kiểm tra chéo độc lập (khác AI thực hiện)',
        estimatedCostUsd: qaRoute.agent?.kind === 'api' ? 0.01 : 0,
      });
    }
  }

  const qLower = text.toLowerCase();
  const matchedSkills = listSkills()
    .filter((s) => s.enabled && (s.triggers.some((t) => qLower.includes(t.toLowerCase())) || qLower.includes(s.name.toLowerCase())))
    .slice(0, 5)
    .map((s) => ({ slug: s.slug, name: s.name }));
  const totalEstimatedCostUsd = Math.round(tasks.reduce((s, t) => s + t.estimatedCostUsd, 0) * 1000) / 1000;
  const strategy = complexity === 'simple'
    ? `Việc đơn giản — chỉ điều động 1 chuyên gia (${tasks[0]?.roleName}) qua ${tasks[0]?.agentName}, tiết kiệm token.`
    : `Việc ${complexity === 'complex' ? 'phức tạp' : 'trung bình'} — phân công ${tasks.length} bước có kiểm tra chéo độc lập.`;

  audit(null, null, 'ceo', 'ceo.analyze', { complexity, steps: tasks.length, matchedSkills: matchedSkills.map((s) => s.slug) });
  return {
    ceo: 'Mây CEO',
    goal: text,
    complexity,
    strategy,
    matchedSkills,
    tasks,
    totalEstimatedCostUsd,
    budgetCapUsd: Number(getSettings().defaultMaxCostUsd || 0),
  };
}
