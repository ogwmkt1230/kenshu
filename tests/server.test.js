/* Apps Script のサービスを最小限まねて、サーバー側の関数を確かめる */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const sheets = {
  '設定': [['項目', '値', '説明'], ['期フォルダID', 'P', ''], ['管理者メール', '', ''],
    ['ブランド対応', 'Yunth→01.Yunth\nNIJI PROTEIN→05.事業部共通費', ''], ['対応がないとき', '06.全社共通費', '']],
  '稟議': [['申請番号', '申請名', '申請者メール', '申請者', 'ブランド', '取引先', '金額（税抜）', '承認日', 'TOKIUMのURL', '状態'],
    ['R1', 'A', 'me@x', 'me', 'NIJI PROTEIN', 's', 1, new Date('2026-12-01'), '', ''],
    ['R2', 'B', 'o@x', 'o', 'Yunth', 's', 1, '2026-12-01', '', ''],
    ['R3', 'C', 'me@x', 'me', '知らないブランド', 's', 1, '2026-12-01', '', '']],
  '検収': [['日時', '申請番号', '回', '検収した人', 'ファイル数', 'ファイル名', 'フォルダURL', 'メモ'],
    [new Date(), 'R1', 1, 'me@x', 1, 'a.pdf', 'u', '']]
};
let email = 'ME@x';
global.SpreadsheetApp = { getActive: () => ({ getSheetByName: n => ({
  getDataRange: () => ({ getValues: () => sheets[n].map(r => r.slice()) }),
  appendRow: r => sheets[n].push(r) }) }) };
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
(0, eval)(fs.readFileSync(path.join(__dirname, '../src/Code.gs'), 'utf8'));

/* 自分の稟議だけが見える（メールの大文字小文字は無視） */
let b = getBoard();
assert.strictEqual(b.isAdmin, false);
assert.deepStrictEqual(b.list.map(r => r.no), ['R1', 'R3']);
assert.strictEqual(b.list[0].kenshu.length, 1);

/* ブランド対応どおりのフォルダに入る */
assert.strictEqual(startKenshu('R1').path, 'P › 05.事業部共通費 › R1 A');
/* 対応がないブランドは既定のフォルダへ */
assert.strictEqual(startKenshu('R3').path, 'P › 06.全社共通費 › R3 C');
/* 他人の稟議は検収できない */
assert.throws(() => startKenshu('R2'), /検収できません/);
/* 2回目の検収は回が増える */
assert.strictEqual(finishKenshu('R1', 'P', ['b.pdf'], 'm').n, 2);
/* ファイルなしでは検収できない */
assert.throws(() => finishKenshu('R1', 'P', [], ''), /1つ以上/);

/* 管理者は全部見える */
sheets['設定'][2][1] = 'boss@x';
email = 'boss@x';
b = getBoard();
assert.strictEqual(b.isAdmin, true);
assert.strictEqual(b.list.length, 3);
console.log('server tests passed');
