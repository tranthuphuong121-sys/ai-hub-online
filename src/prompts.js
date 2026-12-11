// Giao thức trao đổi giữa Orchestrator và AI: lời nhắc chuẩn + trích xuất JSON có kiểm tra.
import { SKILLS } from './config.js';

const SKILL_KEYS = Object.keys(SKILLS).join(', ');

export function extractJson(text) {
  if (!text) return null;
  const blocks = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
  const candidates = [...blocks.reverse(), text];
  for (const c of candidates) {
    const s = c.indexOf('{');
    const e = c.lastIndexOf('}');
    if (s < 0 || e <= s) continue;
    try { return JSON.parse(c.slice(s, e + 1)); } catch {}
  }
  return null;
}

const memoryBlock = (mem) => (mem ? `\n## Bộ nhớ dự án (bắt buộc đọc)\n${mem}\n` : '');
const PLAIN_VIETNAMESE_RULE = 'Viết phần mô tả/tóm tắt cho người dùng bằng tiếng Việt tự nhiên, dễ hiểu; hạn chế tối đa mã viết tắt (T1, P1...), tên biến, tên hàm, mã lỗi hay thuật ngữ kỹ thuật nội bộ nếu không thật sự cần.';

export function analysisPrompt(goal, mem) {
  return `Bạn là chuyên viên phân tích trong một đội AI phần mềm. Phân tích mục tiêu sau của người dùng.
${memoryBlock(mem)}
## Mục tiêu
${goal}

Trả về DUY NHẤT một khối \`\`\`json với cấu trúc:
{"projectType": "web-app|cli|library|data|docs|research|other", "complexity": "low|medium|high",
 "summary": "tóm tắt yêu cầu bằng tiếng Việt", "requiredSkills": {"<skill>": <trọng số 1-5>},
 "risks": ["..."], "assumptions": ["..."], "suggestedTestCommand": "lệnh kiểm thử toàn dự án hoặc rỗng"}
Các skill hợp lệ: ${SKILL_KEYS}.`;
}

export function planPrompt({ goal, analysis, team, mem, critique }) {
  return `Bạn là TRƯỞNG NHÓM của một đội AI phần mềm. Hãy lập kế hoạch và chia nhỏ nhiệm vụ.
Bộ điều phối trung tâm sẽ chọn AI thực hiện/kiểm tra cho từng nhiệm vụ dựa trên hồ sơ năng lực; bạn chỉ cần nêu kỹ năng cần thiết.
${memoryBlock(mem)}
## Mục tiêu
${goal}

## Kết quả phân tích
${JSON.stringify(analysis, null, 2)}

## Thành viên đang kết nối
${team}
${critique ? `\n## Phản biện kế hoạch trước từ AI giám sát (phải xử lý)\n${critique}\n` : ''}
Yêu cầu:
- 2 đến 10 nhiệm vụ, mỗi nhiệm vụ đủ nhỏ để một AI hoàn thành trong một lượt làm việc.
- Nhiệm vụ độc lập không phụ thuộc nhau để chạy song song.
- Mỗi nhiệm vụ có tiêu chí nghiệm thu kiểm chứng được và, nếu có thể, lệnh kiểm thử (chạy trong thư mục gốc dự án).
- Nhiệm vụ đầu tiên nên tạo khung dự án và lệnh kiểm thử nếu dự án là phần mềm.
- ${PLAIN_VIETNAMESE_RULE} (tiêu đề và mục tiêu nhiệm vụ ghi rõ nội dung, không đặt mã kiểu "T1:" vào tiêu đề).

Trả về DUY NHẤT một khối \`\`\`json:
{"summary": "...", "decisions": ["quyết định kỹ thuật ..."], "projectTestCommand": "lệnh kiểm thử toàn dự án hoặc rỗng",
 "tasks": [{"key": "T1", "title": "...", "goal": "...", "inputs": "...", "outputs": "tệp/kết quả đầu ra",
   "acceptance": ["tiêu chí 1", "..."], "priority": 1, "dependsOn": [], "skills": {"coding": 5, "testing": 2},
   "testCommand": "", "timeLimitMin": 20}]}
Các skill hợp lệ: ${SKILL_KEYS}. priority: 1 (cao nhất) đến 5.`;
}

export function planReviewPrompt({ goal, plan }) {
  return `Bạn là AI GIÁM SÁT ĐỘC LẬP. Phản biện kế hoạch do trưởng nhóm lập (bạn không phải người lập).
## Mục tiêu
${goal}
## Kế hoạch
${JSON.stringify(plan, null, 2)}

Kiểm tra: có bao phủ đủ mục tiêu, tiêu chí nghiệm thu có kiểm chứng được, phụ thuộc có hợp lý, có thiếu kiểm thử/bảo mật.
Chỉ "reject" khi có vấn đề thực sự ảnh hưởng tới kết quả. Trả về DUY NHẤT khối \`\`\`json:
{"verdict": "accept|reject", "issues": [{"severity": "critical|major|minor", "title": "...", "description": "...", "evidence": "căn cứ"}], "summary": "..."}`;
}

function taskBlock(task) {
  return `## Nhiệm vụ ${task.key}: ${task.title}
Mục tiêu: ${task.goal}
Dữ liệu đầu vào: ${task.inputs || '(không)'}
Kết quả đầu ra: ${task.outputs || '(không)'}
Tiêu chí nghiệm thu:
${(task.acceptance || []).map((a, i) => `  ${i + 1}. ${a}`).join('\n') || '  (không)'}
Lệnh kiểm thử: ${task.testCommand || '(không có)'}`;
}

const REPORT_SPEC = `Kết thúc câu trả lời bằng một khối \`\`\`json báo cáo:
{"status": "done|need_help|reassign|blocked", "summary": "đã làm gì, tệp nào", "files": ["..."],
 "disputes": [{"issue": <số thứ tự lỗi bị phản biện, bắt đầu từ 1>, "reason": "...", "evidence": "căn cứ: tài liệu, kết quả chạy..."}],
 "requests": [{"type": "help|explain|docs|review|critique|approval", "skill": "<skill cần hỗ trợ>", "content": "..."}]}
- "need_help": phần việc vượt năng lực — nêu rõ trong requests (type "help").
- "reassign": đề nghị chuyển nhiệm vụ cho AI khác, nêu lý do.
- "approval": hành động cần người dùng phê duyệt (triển khai production, xóa dữ liệu, cấp quyền, phát sinh chi phí).
- Trung thực: không báo "done" nếu chưa thực sự hoàn thành.
- Trong "summary": ${PLAIN_VIETNAMESE_RULE}`;

export function executePrompt({ task, mem, kind, snapshot, fix }) {
  const fixBlock = fix ? `
## VÒNG SỬA LỖI ${fix.round}
AI kiểm tra độc lập (${fix.reviewer}) và/hoặc kiểm thử tự động phát hiện các vấn đề sau. Hãy sửa, hoặc phản biện có căn cứ trong "disputes" nếu bạn cho rằng vấn đề không đúng:
${fix.issues.map((x, i) => `${i + 1}. [${x.severity}] ${x.title}: ${x.description}${x.evidence ? ` (căn cứ: ${x.evidence})` : ''}`).join('\n')}
${fix.tests ? `\nKết quả kiểm thử gần nhất (exit ${fix.tests.exitCode}):\n${fix.tests.output.slice(-6000)}` : ''}
${fix.conflicts?.length ? `\nCÁC TỆP CÒN DẤU XUNG ĐỘT GIT (<<<<<<< / >>>>>>>), phải hợp nhất thủ công: ${fix.conflicts.join(', ')}` : ''}` : '';

  if (kind === 'api') {
    return `Bạn là THÀNH VIÊN THỰC HIỆN trong đội AI. Bạn không thể chạy công cụ; hãy trả về toàn bộ nội dung các tệp cần tạo/sửa.
${memoryBlock(mem)}
${taskBlock(task)}
${fixBlock}
## Các tệp hiện có trong thư mục làm việc
${snapshot || '(trống)'}

Trả về DUY NHẤT một khối \`\`\`json:
{"files": [{"path": "đường dẫn tương đối", "content": "TOÀN BỘ nội dung mới"}, {"path": "...", "delete": true}],
 "status": "done|need_help|reassign|blocked", "summary": "...", "disputes": [], "requests": []}
(Ý nghĩa status/disputes/requests như sau.)
${REPORT_SPEC}`;
  }
  return `Bạn là THÀNH VIÊN THỰC HIỆN trong đội AI. Thư mục hiện tại là Git worktree riêng của nhiệm vụ này.
Quy tắc: chỉ sửa tệp trong thư mục hiện tại; không chạy git commit (Hub tự commit); không thay đổi yêu cầu đã thống nhất; đọc .aihub/ trước.
${memoryBlock(mem)}
${taskBlock(task)}
${fixBlock}

Hãy thực hiện nhiệm vụ bằng cách tạo/sửa tệp trực tiếp.
${REPORT_SPEC}`;
}

export function helpPrompt({ task, request, from }) {
  return `Bạn được ${from} yêu cầu HỖ TRỢ trong nhiệm vụ "${task.key}: ${task.title}" (thư mục hiện tại là worktree của nhiệm vụ).
Yêu cầu: ${request.content}
Chỉ làm phần được yêu cầu, không làm lại phần khác. ${REPORT_SPEC}`;
}

export function reviewPrompt({ task, diff, tests, kind, snapshot, final, goal }) {
  return `Bạn là AI KIỂM TRA ĐỘC LẬP. Bạn KHÔNG phải người thực hiện. Không sửa tệp; chỉ đánh giá dựa trên bằng chứng.
${final ? `## NGHIỆM THU CUỐI DỰ ÁN\nMục tiêu ban đầu:\n${goal}\n` : taskBlock(task)}

## Thay đổi (git diff so với main)
${diff.stat}
${diff.diff}
${kind === 'api' && snapshot ? `\n## Nội dung tệp\n${snapshot}` : '(Bạn có thể đọc trực tiếp các tệp trong thư mục hiện tại.)'}

## Kiểm thử tự động
${tests ? `Lệnh: ${tests.command}\nExit code: ${tests.exitCode} (${tests.passed ? 'ĐẠT' : 'KHÔNG ĐẠT'})\n${tests.output.slice(-6000)}` : 'Không có lệnh kiểm thử.'}

Đánh giá theo tiêu chí nghiệm thu: logic, lỗi, bảo mật, phá vỡ chức năng hiện có, thiếu kiểm thử.
- "critical"/"major": lỗi làm không đạt tiêu chí hoặc gây hỏng. "minor": góp ý không chặn nghiệm thu.
- Mỗi vấn đề phải có căn cứ cụ thể (tệp, dòng, kết quả chạy).
- Trong "summary" và mô tả lỗi: ${PLAIN_VIETNAMESE_RULE}
Trả về DUY NHẤT khối \`\`\`json:
{"verdict": "accept|reject", "issues": [{"severity": "critical|major|minor", "title": "...", "description": "...", "evidence": "..."}], "summary": "..."}`;
}

export function arbitratePrompt({ task, issues, disputes, tests }) {
  return `Bạn là TRỌNG TÀI ĐỘC LẬP (không phải người thực hiện hay người kiểm tra). Người thực hiện phản biện một số lỗi do người kiểm tra nêu.
${taskBlock(task)}
## Lỗi bị phản biện và lập luận hai bên
${disputes.map((d) => { const it = issues[d.issue - 1]; return it ? `Lỗi #${d.issue} [${it.severity}] ${it.title}\n- Người kiểm tra: ${it.description} (căn cứ: ${it.evidence || 'không'})\n- Người thực hiện: ${d.reason} (căn cứ: ${d.evidence || 'không'})` : ''; }).join('\n\n')}
## Kiểm thử
${tests ? `exit ${tests.exitCode}\n${tests.output.slice(-4000)}` : 'không có'}
Quyết định dựa trên bằng chứng (tài liệu chính thức, kết quả chạy thực tế), KHÔNG dựa trên số đông hay mức tự tin. Bạn có thể đọc tệp trong thư mục hiện tại.
Trả về DUY NHẤT khối \`\`\`json: {"rulings": [{"issue": <số>, "valid": true|false, "reason": "..."}]}`;
}

export function reportPrompt({ project, tasks, tests }) {
  return `Viết báo cáo bàn giao (tiếng Việt, Markdown) cho dự án sau, CHỈ dựa trên dữ liệu thực tế được cung cấp, không thêm thành tích không có.
Mục tiêu: ${project.goal}
Nhiệm vụ: ${JSON.stringify(tasks)}
Kiểm thử cuối: ${tests ? `${tests.command} -> exit ${tests.exitCode}` : 'không có'}
Gồm: tổng quan, các hạng mục đã làm, cách chạy/kiểm thử, hạn chế còn lại, đề xuất tiếp theo.`;
}
