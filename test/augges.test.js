import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.AIHUB_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-augges-'));
const AUGGES = await import('../src/augges.js');

test('parseMoney đọc chuẩn định dạng tiền Việt Nam và kế toán', () => {
  assert.equal(AUGGES.parseMoney('1.250.000.000 đ'), 1250000000);
  assert.equal(AUGGES.parseMoney('696,505,743'), 696505743);
  assert.equal(AUGGES.parseMoney('12.500,50'), 12500.5);
  assert.equal(AUGGES.parseMoney(''), 0);
});

test('parseAccountingTables trích xuất KPI tài chính từ báo cáo Augges', () => {
  const { kpis, reports } = AUGGES.parseAccountingTables([{
    filename: 'BangCanDoi_Augges.xlsx',
    sheetName: 'CDPS',
    rows: [
      ['Tài khoản', 'Tên tài khoản', 'Dư nợ', 'Dư có'],
      ['111', 'Tiền mặt', '50.000.000', '0'],
      ['112', 'Tiền gửi ngân hàng', '1.000.000.000', '0'],
      ['131', 'Phải thu khách hàng', '420.000.000', '0'],
      ['331', 'Phải trả người bán', '0', '180.000.000'],
      ['511', 'Doanh thu bán hàng', '0', '2.500.000.000'],
      ['642', 'Chi phí quản lý doanh nghiệp', '300.000.000', '0'],
    ],
  }]);
  assert.equal(kpis.cashBank, 1050000000);
  assert.equal(kpis.receivable, 420000000);
  assert.equal(kpis.payable, 180000000);
  assert.equal(kpis.revenue, 2500000000);
  assert.equal(kpis.expense, 300000000);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].rowCount, 6);
});

test('saveConfig ẩn mật khẩu, scanExcelFolder đồng bộ và auggesChatContext bơm vào Chat', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-aug-exp-'));
  try {
    fs.writeFileSync(path.join(dir, 'CongNo_Augges.csv'),
      'Tài khoản,Diễn giải,Số tiền\n131,Phải thu khách hàng AMC,696505743\n511,Doanh thu bán hàng,1500000000\n', 'utf8');
    const cfg = AUGGES.saveConfig({ sqlServer: '192.168.1.50\\SQLEXPRESS', database: 'Augges2026', username: 'readonly', password: 'secret', exportDir: dir });
    assert.equal(cfg.hasPassword, true);
    assert.equal(cfg.password, undefined);

    const snap = AUGGES.scanExcelFolder();
    assert.equal(snap.source, 'excel_folder');
    assert.equal(snap.kpis.receivable, 696505743);
    assert.equal(snap.kpis.revenue, 1500000000);

    const ctx = AUGGES.auggesChatContext('Kiểm tra công nợ Augges hôm nay');
    assert.ok(ctx.includes('AUGGES 2026'));
    assert.ok(ctx.includes('696.505.743') || ctx.includes('696,505,743'));
    assert.equal(AUGGES.auggesChatContext('hôm nay trời đẹp'), '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
