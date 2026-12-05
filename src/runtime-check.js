const MINIMUM_VERSION = '22.13.0';
const MAXIMUM_MAJOR = 27;

export const SUPPORTED_RANGE = `>=${MINIMUM_VERSION} <${MAXIMUM_MAJOR}`;

export async function checkRuntime({ version, loadSqlite }) {
  try {
    await loadSqlite();
  } catch {
    return {
      ok: false,
      message: `Không thể nạp node:sqlite trên Node.js ${version}. Hãy cài Node.js trong khoảng ${SUPPORTED_RANGE} rồi khởi động lại AI Hub.`,
    };
  }

  const major = Number(version.replace(/^v/, '').split('.')[0]);
  if (major >= MAXIMUM_MAJOR) {
    return {
      ok: true,
      warning: `Node.js ${version} nằm ngoài khoảng hỗ trợ ${SUPPORTED_RANGE}. AI Hub vẫn tiếp tục khởi động.`,
    };
  }

  return { ok: true };
}
