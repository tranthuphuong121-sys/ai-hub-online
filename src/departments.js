// Agent Registry mở rộng: quản lý các Phòng ban chuyên môn, Nhân sự AI (vai trò, tính cách, chuyên môn, quyền hạn, kỹ năng) và gắn kết nối AI thực tế.
import { all, audit, emit, get, J, now, run, uid } from './db.js';

export const DEFAULT_DEPARTMENTS = [
  { id: 'dept_exec', name: 'Ban điều hành', icon: '👑', description: 'Điều phối tổng thể, lập kế hoạch, phân tích nghiệp vụ và nghiên cứu thông tin.', sort_order: 1 },
  { id: 'dept_tech', name: 'Phòng công nghệ', icon: '💻', description: 'Kiến trúc hệ thống, lập trình Web/App/GAS, cơ sở dữ liệu, DevOps và review mã.', sort_order: 2 },
  { id: 'dept_acc', name: 'Phòng kế toán và tài chính', icon: '📊', description: 'Kế toán, công nợ, hồ sơ thanh toán, bảo lãnh ngân hàng, Excel/Sheets và đối chiếu chứng từ.', sort_order: 3 },
  { id: 'dept_creative', name: 'Phòng sáng tạo', icon: '🎨', description: 'UI/UX, đồ họa, game, nội dung, âm thanh, video và thiết kế thuyết trình.', sort_order: 4 },
  { id: 'dept_qa', name: 'Phòng kiểm soát chất lượng', icon: '🛡️', description: 'Kiểm thử, bảo mật, hiệu năng, phản biện độc lập, kiểm tra dữ liệu và tài liệu.', sort_order: 5 },
];

export const DEFAULT_ROLES = [
  // Ban điều hành
  { id: 'role_ceo', department_id: 'dept_exec', name: 'Mây CEO', title: 'Giám đốc điều hành AI', personality: 'Quyết đoán, nhìn tổng thể, tiết kiệm chi phí và chỉ huy đúng người đúng việc.', specialties: { architecture: 5, business_analysis: 5, logic: 5 }, permissions: ['read', 'plan', 'delegate', 'review'], skills: ['tao-tai-lieu-bao-cao', 'nghien-cuu-internet'] },
  { id: 'role_pm', department_id: 'dept_exec', name: 'Trưởng dự án', title: 'Project Manager', personality: 'Chặt chẽ về tiến độ, mốc bàn giao và phụ thuộc giữa các đầu việc.', specialties: { business_analysis: 4, logic: 4, documentation: 4 }, permissions: ['read', 'plan', 'delegate'], skills: ['tao-tai-lieu-bao-cao', 'github-workflow'] },
  { id: 'role_ba', department_id: 'dept_exec', name: 'Chuyên viên phân tích', title: 'Business Analyst', personality: 'Cẩn thận, hỏi rõ ràng ràng buộc nghiệp vụ trước khi làm.', specialties: { business_analysis: 5, documentation: 4, logic: 4 }, permissions: ['read', 'plan'], skills: ['tao-tai-lieu-bao-cao', 'google-sheets'] },
  { id: 'role_research', department_id: 'dept_exec', name: 'Chuyên viên nghiên cứu', title: 'Research Agent', personality: 'Trung thực, luôn kiểm chứng nguồn tin và dẫn chứng rõ ràng.', specialties: { research: 5, accuracy: 5, documentation: 3 }, permissions: ['read', 'web_search'], skills: ['nghien-cuu-internet', 'seo-chuyen-sau'] },

  // Phòng công nghệ
  { id: 'role_arch', department_id: 'dept_tech', name: 'Kiến trúc sư hệ thống', title: 'System Architect', personality: 'Tư duy module hóa, bảo mật và khả năng mở rộng dài hạn.', specialties: { architecture: 5, coding: 4, security: 4 }, permissions: ['read', 'write', 'review'], skills: ['thiet-ke-co-so-du-lieu', 'github-workflow'] },
  { id: 'role_fe', department_id: 'dept_tech', name: 'Lập trình viên Frontend', title: 'Frontend Developer', personality: 'Tỉ mỉ giao diện, responsive và trải nghiệm người dùng mượt mà.', specialties: { coding: 5, ui_ux: 4, testing: 3 }, permissions: ['read', 'write'], skills: ['thiet-ke-ui-ux', 'kiem-thu-phan-mem'] },
  { id: 'role_be', department_id: 'dept_tech', name: 'Lập trình viên Backend', title: 'Backend Developer', personality: 'Ưu tiên tính đúng đắn, hiệu năng API và xử lý lỗi an toàn.', specialties: { coding: 5, architecture: 4, security: 4 }, permissions: ['read', 'write', 'terminal'], skills: ['thiet-ke-co-so-du-lieu', 'kiem-tra-bao-mat'] },
  { id: 'role_fs', department_id: 'dept_tech', name: 'Lập trình viên Full-stack', title: 'Full-stack Developer', personality: 'Linh hoạt nối từ cơ sở dữ liệu đến giao diện người dùng.', specialties: { coding: 5, architecture: 4, testing: 4 }, permissions: ['read', 'write', 'terminal'], skills: ['github-workflow', 'kiem-thu-phan-mem'] },
  { id: 'role_gas', department_id: 'dept_tech', name: 'Chuyên gia Apps Script', title: 'Google Apps Script Expert', personality: 'Tối ưu tự động hóa Google Sheets, Drive, Gmail bằng script gọn nhẹ.', specialties: { coding: 5, business_analysis: 3 }, permissions: ['read', 'write'], skills: ['google-apps-script', 'google-sheets'] },
  { id: 'role_db', department_id: 'dept_tech', name: 'Kỹ sư cơ sở dữ liệu', title: 'Database Engineer', personality: 'Chặt chẽ về khóa ngoại, chỉ mục, sao lưu và toàn vẹn dữ liệu.', specialties: { architecture: 4, coding: 4, accuracy: 5 }, permissions: ['read', 'write'], skills: ['thiet-ke-co-so-du-lieu'] },
  { id: 'role_android', department_id: 'dept_tech', name: 'Lập trình viên Android', title: 'Android Developer', personality: 'Nắm vững Gradle, Kotlin/Java và kiểm tra tương thích thiết bị.', specialties: { coding: 5, testing: 4 }, permissions: ['read', 'write', 'terminal'], skills: ['phat-trien-android', 'kiem-thu-phan-mem'] },
  { id: 'role_devops', department_id: 'dept_tech', name: 'Kỹ sư DevOps', title: 'DevOps Engineer', personality: 'Ưu tiên tự động hóa CI/CD, sao lưu và khôi phục nhanh.', specialties: { coding: 4, security: 4, testing: 4 }, permissions: ['read', 'write', 'terminal'], skills: ['github-workflow', 'kiem-tra-bao-mat'] },
  { id: 'role_coderev', department_id: 'dept_tech', name: 'Người rà soát mã', title: 'Code Reviewer', personality: 'Khách quan, soi kỹ lỗi biên, lặp logic và lỗ hổng bảo mật.', specialties: { testing: 5, security: 5, logic: 5 }, permissions: ['read', 'review'], skills: ['kiem-tra-bao-mat', 'kiem-thu-phan-mem'] },

  // Phòng kế toán và tài chính
  { id: 'role_acc', department_id: 'dept_acc', name: 'Chuyên gia kế toán', title: 'Kế toán tổng hợp', personality: 'Chính xác tuyệt đối từng con số, không suy đoán số liệu thiếu.', specialties: { accuracy: 5, business_analysis: 5, logic: 5 }, permissions: ['read', 'propose_sheets'], skills: ['excel-chuyen-sau', 'google-sheets'] },
  { id: 'role_debt', department_id: 'dept_acc', name: 'Chuyên gia công nợ', title: 'Quản lý công nợ', personality: 'Theo sát hạn thanh toán, đối chiếu phát sinh và cảnh báo lệch.', specialties: { accuracy: 5, business_analysis: 4 }, permissions: ['read', 'propose_sheets'], skills: ['quan-ly-cong-no', 'google-sheets'] },
  { id: 'role_pay', department_id: 'dept_acc', name: 'Chuyên gia hồ sơ thanh toán', title: 'Hồ sơ thanh toán', personality: 'Kiểm tra đủ chứng từ, hợp đồng, biên bản nghiệm thu theo đúng đợt.', specialties: { accuracy: 5, documentation: 4 }, permissions: ['read', 'propose_sheets'], skills: ['ho-so-thanh-toan', 'excel-chuyen-sau'] },
  { id: 'role_bank', department_id: 'dept_acc', name: 'Chuyên gia bảo lãnh ngân hàng', title: 'Bảo lãnh & Giải tỏa', personality: 'Theo dõi ngày hết hạn, giá trị bảo lãnh và điều kiện giải tỏa.', specialties: { accuracy: 5, business_analysis: 4 }, permissions: ['read', 'propose_sheets'], skills: ['bao-lanh-ngan-hang', 'tao-tai-lieu-bao-cao'] },
  { id: 'role_sheets', department_id: 'dept_acc', name: 'Chuyên gia Excel & Sheets', title: 'Excel & Google Sheets', personality: 'Thành thạo công thức, đối soát bảng lớn và chuẩn hóa dữ liệu.', specialties: { coding: 3, accuracy: 5, business_analysis: 4 }, permissions: ['read', 'propose_sheets'], skills: ['excel-chuyen-sau', 'google-sheets', 'google-apps-script'] },
  { id: 'role_ocr', department_id: 'dept_acc', name: 'Chuyên gia OCR hóa đơn', title: 'Bóc tách hóa đơn & PDF', personality: 'Đọc kỹ số hóa đơn, MST, ngày, thành tiền từ ảnh/PDF và báo chỗ mờ.', specialties: { accuracy: 5, research: 3 }, permissions: ['read'], skills: ['ocr-hoa-don'] },
  { id: 'role_recon', department_id: 'dept_acc', name: 'Chuyên gia đối chiếu chứng từ', title: 'Đối chiếu 3 bên', personality: 'Phát hiện trùng mã, sai đơn giá, lệch tổng tiền giữa chứng từ và sổ.', specialties: { accuracy: 5, logic: 5 }, permissions: ['read'], skills: ['quan-ly-cong-no', 'ho-so-thanh-toan'] },

  // Phòng sáng tạo
  { id: 'role_uiux', department_id: 'dept_creative', name: 'Thiết kế UI/UX', title: 'UI/UX Designer', personality: 'Thẩm mỹ tinh tế, ưu tiên rõ ràng, dễ bấm trên cả máy tính và điện thoại.', specialties: { ui_ux: 5, creativity: 5 }, permissions: ['read', 'write'], skills: ['thiet-ke-ui-ux'] },
  { id: 'role_gfx', department_id: 'dept_creative', name: 'Thiết kế đồ họa', title: 'Graphic Designer', personality: 'Sáng tạo hình ảnh, bố cục màu sắc hài hòa.', specialties: { creativity: 5, ui_ux: 4 }, permissions: ['read', 'write'], skills: ['thiet-ke-ui-ux'] },
  { id: 'role_game', department_id: 'dept_creative', name: 'Lập trình viên Game', title: 'Game Developer', personality: 'Tư duy vòng lặp mượt mà, hiệu ứng sinh động.', specialties: { coding: 4, creativity: 5 }, permissions: ['read', 'write'], skills: ['thiet-ke-ui-ux'] },
  { id: 'role_content', department_id: 'dept_creative', name: 'Sáng tạo nội dung', title: 'Content Creator', personality: 'Viết tiếng Việt tự nhiên, thu hút, đúng ngữ cảnh doanh nghiệp.', specialties: { creativity: 5, documentation: 4 }, permissions: ['read'], skills: ['seo-chuyen-sau', 'tao-tai-lieu-bao-cao'] },
  { id: 'role_audio', department_id: 'dept_creative', name: 'Kỹ sư âm thanh', title: 'Audio Engineer', personality: 'Chú trọng chất lượng giọng đọc, nhịp ngắt và lọc tạp âm.', specialties: { creativity: 4, accuracy: 3 }, permissions: ['read'], skills: ['tao-tai-lieu-bao-cao'] },
  { id: 'role_video', department_id: 'dept_creative', name: 'Sản xuất Video', title: 'Video Producer', personality: 'Dựng kịch bản mạch lạc, chuyển cảnh hợp lý.', specialties: { creativity: 5, coding: 3 }, permissions: ['read', 'write'], skills: ['remotion-video'] },
  { id: 'role_slide', department_id: 'dept_creative', name: 'Thiết kế thuyết trình', title: 'Presentation Designer', personality: 'Cô đọng ý chính thành slide rõ ràng, trực quan.', specialties: { creativity: 4, documentation: 5 }, permissions: ['read'], skills: ['tao-tai-lieu-bao-cao'] },

  // Phòng kiểm soát chất lượng
  { id: 'role_qa', department_id: 'dept_qa', name: 'Kỹ sư kiểm thử', title: 'QA Tester', personality: 'Không tin lời hứa suông, luôn chạy kiểm thử thật và kiểm tra biên.', specialties: { testing: 5, accuracy: 5, logic: 4 }, permissions: ['read', 'terminal', 'review'], skills: ['kiem-thu-phan-mem'] },
  { id: 'role_sec', department_id: 'dept_qa', name: 'Kỹ sư bảo mật', title: 'Security Engineer', personality: 'Cẩn trọng với khóa bí mật, phân quyền, injection và dữ liệu nhạy cảm.', specialties: { security: 5, logic: 5 }, permissions: ['read', 'review'], skills: ['kiem-tra-bao-mat'] },
  { id: 'role_perf', department_id: 'dept_qa', name: 'Kỹ sư hiệu năng', title: 'Performance Engineer', personality: 'Đo thời gian phản hồi, tối ưu truy vấn và mức tiêu thụ token.', specialties: { testing: 4, architecture: 4, logic: 4 }, permissions: ['read', 'terminal'], skills: ['kiem-thu-phan-mem'] },
  { id: 'role_critic', department_id: 'dept_qa', name: 'Phản biện độc lập', title: 'Critical Reviewer', personality: 'Đặt câu hỏi phản biện sắc bén dựa trên bằng chứng thực tế.', specialties: { logic: 5, accuracy: 5, testing: 4 }, permissions: ['read', 'review'], skills: ['kiem-thu-phan-mem', 'kiem-tra-bao-mat'] },
  { id: 'role_valid', department_id: 'dept_qa', name: 'Kiểm định dữ liệu', title: 'Data Validator', personality: 'Soát tính khớp tổng, định dạng ngày/tiền và dữ liệu trùng lặp.', specialties: { accuracy: 5, logic: 5 }, permissions: ['read'], skills: ['excel-chuyen-sau', 'quan-ly-cong-no'] },
  { id: 'role_docs', department_id: 'dept_qa', name: 'Chuyên viên tài liệu', title: 'Documentation Agent', personality: 'Viết hướng dẫn cài đặt, sử dụng và bàn giao dễ hiểu.', specialties: { documentation: 5, accuracy: 4 }, permissions: ['read', 'write'], skills: ['tao-tai-lieu-bao-cao'] },
];

export function seedDepartments() {
  const ts = now();
  for (const d of DEFAULT_DEPARTMENTS) {
    run(
      'INSERT OR IGNORE INTO departments (id, name, description, icon, sort_order, created_at) VALUES (?,?,?,?,?,?)',
      d.id, d.name, d.description, d.icon, d.sort_order, ts,
    );
  }
  for (const r of DEFAULT_ROLES) {
    run(
      `INSERT OR IGNORE INTO company_roles (id, department_id, name, title, personality, specialties_json, permissions_json, agent_id, skills_json, enabled, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      r.id, r.department_id, r.name, r.title, r.personality,
      JSON.stringify(r.specialties || {}), JSON.stringify(r.permissions || ['read']),
      '', JSON.stringify(r.skills || []), 1, ts, ts,
    );
  }
}

const mapRole = (r) => (r ? ({
  id: r.id,
  departmentId: r.department_id,
  name: r.name,
  title: r.title,
  personality: r.personality || '',
  specialties: J(r.specialties_json, {}),
  permissions: J(r.permissions_json, ['read']),
  agentId: r.agent_id || '',
  skills: J(r.skills_json, []),
  enabled: Boolean(r.enabled),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
}) : null);

export function listDepartments() {
  seedDepartments();
  const depts = all('SELECT * FROM departments ORDER BY sort_order ASC, created_at ASC');
  const roles = all('SELECT * FROM company_roles ORDER BY created_at ASC').map(mapRole);
  return depts.map((d) => ({
    id: d.id,
    name: d.name,
    description: d.description || '',
    icon: d.icon || '🏢',
    sortOrder: d.sort_order || 0,
    roles: roles.filter((r) => r.departmentId === d.id),
  }));
}

export function listRoles() {
  seedDepartments();
  return all('SELECT * FROM company_roles ORDER BY created_at ASC').map(mapRole);
}

export function getRole(id) {
  seedDepartments();
  return mapRole(get('SELECT * FROM company_roles WHERE id = ?', String(id || '')));
}

export function saveDepartment(input = {}) {
  seedDepartments();
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Cần tên phòng ban');
  const id = String(input.id || '').trim() || uid('dept_');
  const existing = get('SELECT id FROM departments WHERE id = ?', id);
  if (existing) {
    run('UPDATE departments SET name = ?, description = ?, icon = ? WHERE id = ?',
      name, String(input.description || '').trim(), String(input.icon || '🏢').trim() || '🏢', id);
  } else {
    const maxOrder = get('SELECT MAX(sort_order) m FROM departments')?.m || 5;
    run('INSERT INTO departments (id, name, description, icon, sort_order, created_at) VALUES (?,?,?,?,?,?)',
      id, name, String(input.description || '').trim(), String(input.icon || '🏢').trim() || '🏢', maxOrder + 1, now());
  }
  audit(null, null, 'user', 'department.save', { id, name });
  emit('departments');
  return listDepartments().find((d) => d.id === id);
}

export function deleteDepartment(id) {
  const row = get('SELECT id, name FROM departments WHERE id = ?', String(id || ''));
  if (!row) throw new Error('Không tìm thấy phòng ban');
  if (id === 'dept_exec') throw new Error('Không thể xóa Ban điều hành');
  run('DELETE FROM company_roles WHERE department_id = ?', id);
  run('DELETE FROM departments WHERE id = ?', id);
  audit(null, null, 'user', 'department.delete', { id, name: row.name });
  emit('departments');
  return { ok: true, id };
}

export function saveRole(input = {}) {
  seedDepartments();
  const name = String(input.name || '').trim();
  const title = String(input.title || name).trim();
  const departmentId = String(input.departmentId || input.department_id || 'dept_exec').trim();
  if (!name) throw new Error('Cần tên nhân sự AI');
  if (!get('SELECT 1 FROM departments WHERE id = ?', departmentId)) throw new Error('Phòng ban không tồn tại');
  const id = String(input.id || '').trim() || uid('role_');
  const ts = now();
  const specialties = typeof input.specialties === 'object' && input.specialties ? input.specialties : { logic: 3 };
  const permissions = Array.isArray(input.permissions) ? input.permissions : ['read'];
  const skills = Array.isArray(input.skills) ? input.skills : [];
  const existing = get('SELECT id FROM company_roles WHERE id = ?', id);
  if (existing) {
    run(
      `UPDATE company_roles SET department_id=?, name=?, title=?, personality=?, specialties_json=?, permissions_json=?, agent_id=?, skills_json=?, enabled=?, updated_at=? WHERE id=?`,
      departmentId, name, title, String(input.personality || '').trim(),
      JSON.stringify(specialties), JSON.stringify(permissions),
      String(input.agentId || input.agent_id || '').trim(), JSON.stringify(skills),
      input.enabled === false ? 0 : 1, ts, id,
    );
  } else {
    run(
      `INSERT INTO company_roles (id, department_id, name, title, personality, specialties_json, permissions_json, agent_id, skills_json, enabled, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, departmentId, name, title, String(input.personality || '').trim(),
      JSON.stringify(specialties), JSON.stringify(permissions),
      String(input.agentId || input.agent_id || '').trim(), JSON.stringify(skills),
      input.enabled === false ? 0 : 1, ts, ts,
    );
  }
  audit(null, null, 'user', 'role.save', { id, name, departmentId });
  emit('departments');
  return getRole(id);
}

export function deleteRole(id) {
  if (id === 'role_ceo') throw new Error('Không thể xóa vai trò Mây CEO');
  run('DELETE FROM company_roles WHERE id = ?', String(id || ''));
  audit(null, null, 'user', 'role.delete', { id });
  emit('departments');
  return { ok: true, id };
}
