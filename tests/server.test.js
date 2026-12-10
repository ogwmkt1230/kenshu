/* Apps Script のサービスを最小限まねて、サーバー側の関数を確かめる */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const sheets = {
  '設定': [['項目', '値', '説明'], ['期フォルダID', 'P', ''], ['管理者メール', '', ''],
    ['ブランド対応', 'Yunth→01.Yunth\nNIJI PROTEIN→05.事業部共通費', ''], ['対応がないとき', '06.全社共通費', '']],
  '稟議': [['申請番号', '申請名', '申請者メール', '申請者', 'ブランド', '取引先', '金額（税抜）', '承認日', 'TOKIUMのURL', '状態'],
    ['R1', 'A', 'me@x', 'me', 'NIJI PROTEIN', 's', 1, new Date('2026-12-01'), '', ''],
    ['R2', 'B', 'o@x', 'o', 'Yunth', 's', 1, '2026-12-01', '', '']],
  '請求書': [['請求書ID', '請求書番号', '取引先', '金額', '支払期日', '状態', '担当者メール', '担当者', '稟議番号', '請求書のURL', '更新日時'],
    ['I1', 'N1', 's', 100, '2026-12-31', '承認済み', 'keiri@x', '経理', 'R1', '', ''],
    ['I2', 'N2', 's', 100, '2026-12-31', '申請中', 'o@x', 'o', 'R2', '', ''],
    ['I3', 'N3', 's', 100, '2026-12-31', '申請中', 'ME@x', 'me', '', '', ''],
    ['I4', 'N4', 's', 100, '2026-12-31', '申請中', 'o@x', 'o', 'R2,R1', '', '']],
  '検収': [['日時', '請求書ID', '請求書番号', '稟議番号', '回', '検収した人', 'ファイル数', 'ファイル名', 'フォルダURL', 'メモ'],
    [new Date(), 'I1', 'N1', 'R1', 1, 'me@x', 1, 'a.pdf', 'u', '']]
};
let email = 'ME@x';
function sheet(n) {
  return {
    getDataRange: () => ({ getValues: () => sheets[n].map(r => r.slice()) }),
    appendRow: r => sheets[n].push(r)
  };
}
global.SpreadsheetApp = { getActive: () => ({ getSheetByName: n => (sheets[n] ? sheet(n) : null) }) };
global.Session = { getActiveUser: () => ({ getEmail: () => email }) };
global.Utilities = { formatDate: d => d.toISOString() };
const folders = {};
function mk(name) {
  return { getName: () => name.split('/').pop(), getId: () => name, getUrl: () => 'u/' + name,
    getFoldersByName: n => { const f = folders[name + '/' + n]; return { hasNext: () => !!f, next: () => f }; },
    createFolder: n => (folders[name + '/' + n] = mk(name + '/' + n)) };
}
global.DriveApp = { getFolderById: id => mk(id) };
global.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
for (const f of ['Code.gs', 'Tokium.gs']) (0, eval)(fs.readFileSync(path.join(__dirname, '../src', f), 'utf8'));

/* --- 請求書APIの変換 --- */
const url = reportsUrl_({ statuses: ['applying', 'approved'], updated_from: '2026-12-01T00:00:00+09:00', limit: 100, offset: 0, empty: '' });
assert.ok(url.startsWith('https:' + '/' + '/secure.keihi.com/api/v2/payment_requests/reports.json?'));
assert.ok(url.includes('statuses%5B%5D=applying&statuses%5B%5D=approved'));
assert.ok(url.includes('updated_from=2026-12-01T00%3A00%3A00%2B09%3A00'));
assert.ok(!url.includes('empty'));

const api = {
  id: 'uuid-1', report_number: 'INV-9', sequence_number: 'S9', total_amount: 110000, due_at: '2026-12-31',
  status: 'approved', updated_at: '2026-12-10T10:00:00+09:00', report_detail_url: 'detail',
  payment_method: { supplier_name: '取引先A' },
  in_charge: { users: [{ name: '担当1', email: 'a@x' }, { name: '担当2', email: 'b@x' }] },
  report_items: [{ purchase_order_number: 'R-1' }, { purchase_order_number: 'R-2、R-1' }, { purchase_order_number: null }]
};
assert.deepStrictEqual(invoiceRow_(api), ['uuid-1', 'INV-9', '取引先A', 110000, '2026-12-31', '承認済み', 'a@x,b@x', '担当1、担当2', 'R-1,R-2', 'detail', '2026-12-10T10:00:00+09:00']);
/* 発注書番号が空なら稟議番号も空、請求書番号がなければ申請ID */
assert.deepStrictEqual(ringiNosOf_({ report_items: [] }), []);
assert.strictEqual(invoiceRow_({ id: 'x', sequence_number: 'S1', status: 'paid' })[1], 'S1');
assert.strictEqual(invoiceRow_({ id: 'x', status: 'paid' })[5], '支払処理済み');

/* --- 一覧：担当者か、結びついた稟議の申請者なら見える --- */
let b = getBoard();
assert.strictEqual(b.isAdmin, false);
assert.deepStrictEqual(b.list.map(v => v.id), ['I1', 'I3', 'I4']);
assert.strictEqual(b.list[0].kenshu.length, 1);
assert.strictEqual(b.list[0].ringi[0].title, 'A');

/* --- 保存先 --- */
/* 稟議のブランドに従う */
assert.strictEqual(startKenshu('I1').path, 'P › 05.事業部共通費 › R1 A › 請求書 N1');
/* 稟議なしは既定のフォルダ */
assert.strictEqual(startKenshu('I3').path, 'P › 06.全社共通費 › 稟議なし › 請求書 N3');
/* 複数の稟議にまたがるときは最初の稟議 */
assert.strictEqual(startKenshu('I4').path, 'P › 01.Yunth › R2 B › 請求書 N4');
/* 見えない請求書は検収できない */
assert.throws(() => startKenshu('I2'), /検収できません/);

/* --- 記録 --- */
assert.strictEqual(finishKenshu('I1', 'P', ['b.pdf'], 'm').n, 2);
const last = sheets['検収'][sheets['検収'].length - 1];
assert.deepStrictEqual(last.slice(1, 6), ['I1', 'N1', 'R1', 2, 'me@x']);
assert.throws(() => finishKenshu('I1', 'P', [], ''), /1つ以上/);

/* --- 管理者は全部見える --- */
sheets['設定'][2][1] = 'boss@x';
email = 'boss@x';
b = getBoard();
assert.strictEqual(b.isAdmin, true);
assert.strictEqual(b.list.length, 4);
console.log('server tests passed');
