/**
 * TOKIUMインボイスの請求書取得API
 * 仕様：TOKIUMインボイス・電子帳簿保存 標準API仕様書「2請求書取得API」
 * APIキーはスクリプトプロパティ TOKIUM_API_KEY に保存（メニュー「TOKIUMのAPIキーを登録」）
 */

var TOKIUM_BASE = 'https:' + '/' + '/secure.keihi.com';
var TOKIUM_REPORTS_PATH = '/api/v2/payment_requests/reports.json';
var IMPORT_STATUSES = ['applying', 'approved', 'paid'];
var STATUS_LABEL = { created: '申請前', aborted: 'フロー変更待ち', recalled: '取り下げ', rejected: '差し戻し', applying: '申請中', approved: '承認済み', paid: '支払処理済み' };

/** GETのURLを組み立てる（配列は key[]=値 の形） */
function reportsUrl_(params) {
  var q = [];
  Object.keys(params).forEach(function (k) {
    var v = params[k];
    if (v === undefined || v === null || v === '') return;
    if (Array.isArray(v)) v.forEach(function (x) { q.push(encodeURIComponent(k + '[]') + '=' + encodeURIComponent(x)); });
    else q.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
  });
  return TOKIUM_BASE + TOKIUM_REPORTS_PATH + (q.length ? '?' + q.join('&') : '');
}

/** 明細の発注書番号から稟議番号の一覧を作る（重複なし・出てきた順） */
function ringiNosOf_(report) {
  var seen = {}, out = [];
  (report.report_items || []).forEach(function (it) {
    String(it.purchase_order_number || '').split(/[,、\s]+/).forEach(function (no) {
      no = no.trim();
      if (no && !seen[no]) { seen[no] = true; out.push(no); }
    });
  });
  return out;
}

/** APIの請求書1件 → 「請求書」タブの1行 */
function invoiceRow_(r) {
  var users = (r.in_charge && r.in_charge.users) || [];
  var pm = r.payment_method || {};
  return [
    String(r.id),
    r.report_number || r.sequence_number || '',
    pm.supplier_name || r.send_from || '',
    Number(r.total_amount || 0),
    String(r.due_at || '').slice(0, 10),
    STATUS_LABEL[r.status] || r.status || '',
    users.map(function (u) { return u.email; }).filter(String).join(','),
    users.map(function (u) { return u.name; }).filter(String).join('、'),
    ringiNosOf_(r).join(','),
    r.report_detail_url || '',
    String(r.updated_at || '')
  ];
}

var INVOICE_HEADERS = ['請求書ID', '請求書番号', '取引先', '金額', '支払期日', '状態', '担当者メール', '担当者', '稟議番号', '請求書のURL', '更新日時'];

/** TOKIUMから請求書を取り込み、「請求書」タブを更新する（同じ請求書IDは上書き） */
function importInvoices() {
  var key = PropertiesService.getScriptProperties().getProperty('TOKIUM_API_KEY');
  if (!key) throw new Error('TOKIUMのAPIキーが登録されていません（メニュー「TOKIUMのAPIキーを登録」）');
  var days = Number(settingsRaw_()['取り込む期間（日）'] || 90);
  var from = new Date(Date.now() - days * 86400000);
  var fromStr = Utilities.formatDate(from, 'Asia/Tokyo', "yyyy-MM-dd'T'HH:mm:ssXXX");

  var all = [], offset = 0, total = Infinity;
  while (offset < total) {
    var url = reportsUrl_({ statuses: IMPORT_STATUSES, updated_from: fromStr, limit: 100, offset: offset });
    var res = UrlFetchApp.fetch(url, {
      method: 'get', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
    });
    var code = res.getResponseCode();
    if (code === 429) { Utilities.sleep(20000); continue; }
    if (code !== 200) throw new Error('TOKIUMの請求書取得に失敗しました（' + code + '）：' + res.getContentText().slice(0, 300));
    var body = JSON.parse(res.getContentText());
    all = all.concat(body.data || []);
    total = Number(body.count || 0);
    offset += 100;
    if (!(body.data || []).length) break;
  }

  var sh = ensureSheet_(SpreadsheetApp.getActive(), SHEET.INVOICE, INVOICE_HEADERS);
  var n = upsertRows_(sh, all.map(invoiceRow_));
  return { fetched: all.length, written: n };
}

/** 1列目をキーに上書き・追加する。書いた行数を返す */
function upsertRows_(sh, rows) {
  if (!rows.length) return 0;
  var last = sh.getLastRow();
  var keys = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  var idx = {};
  keys.forEach(function (k, i) { idx[k] = i + 2; });
  var append = [];
  rows.forEach(function (row) {
    var at = idx[String(row[0])];
    if (at) sh.getRange(at, 1, 1, row.length).setValues([row]);
    else append.push(row);
  });
  if (append.length) sh.getRange(sh.getLastRow() + 1, 1, append.length, append[0].length).setValues(append);
  return rows.length;
}

/* ---------- メニューから ---------- */

function registerApiKey() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('TOKIUMのAPIキーを登録', 'TOKIUMの管理画面で発行したAPIキーを貼ってください（このスクリプトだけに保存されます）', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var key = r.getResponseText().trim();
  if (!key) return;
  PropertiesService.getScriptProperties().setProperty('TOKIUM_API_KEY', key);
  ui.alert('APIキーを登録しました。「請求書を取り込む」で試せます。');
}

function importInvoicesMenu() {
  var out = importInvoices();
  SpreadsheetApp.getUi().alert('TOKIUMから請求書を' + out.fetched + '件取り込みました。');
}

/** 毎時の取り込みをオンにする（重ねて作らない） */
function enableHourlyImport() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'importInvoices') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('importInvoices').timeBased().everyHours(1).create();
  SpreadsheetApp.getUi().alert('1時間ごとにTOKIUMから請求書を取り込みます。');
}
