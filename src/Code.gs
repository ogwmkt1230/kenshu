/**
 * 検収・成果物アプリ（試作）
 * - TOKIUMの請求書ごとに検収する（同じ請求書に何回でも検収できる）
 * - 請求書と稟議は、明細の「発注書番号」に入れた稟議番号で結びつける
 * - 成果物は「01.成果物 › 期フォルダ › ブランドフォルダ › 稟議番号 申請名 › 請求書 請求書番号」に保存
 * - ウェブアプリは「自分として実行」「組織内の全員」でデプロイする
 */

var SHEET = { RINGI: '稟議', INVOICE: '請求書', KENSHU: '検収', SETTINGS: '設定' };

var RINGI_HEADERS = ['申請番号', '申請名', '申請者メール', '申請者', 'ブランド', '取引先', '金額（税抜）', '承認日', 'TOKIUMのURL', '状態'];
var KENSHU_HEADERS = ['日時', '請求書ID', '請求書番号', '稟議番号', '回', '検収した人', 'ファイル数', 'ファイル名', 'フォルダURL', 'メモ'];

var DEFAULT_SETTINGS = [
  ['期フォルダID', '1LfxguX-faiIRa3HfajjbueY2i-N9ZJpv', '「01.成果物」の下の今期のフォルダ（2027年３月期）'],
  ['管理者メール', '', '全部の請求書を見られる人。カンマ区切り'],
  ['ブランド対応', 'Yunth→01.Yunth\nBrighte→02.Brighte\nStraine→03.Straine\nLOEM TOKYO→04.LOEM\nNIJI PROTEIN→05.事業部共通費\n17skin→05.事業部共通費\nブランド事業部→05.事業部共通費\n共通・未配賦→06.全社共通費', 'TOKIUMのブランド→フォルダ名。1行に1つ'],
  ['対応がないとき', '06.全社共通費', 'ブランド対応にない・稟議が分からないときに使うフォルダ名'],
  ['取り込む期間（日）', '90', 'TOKIUMから、この日数のあいだに更新された請求書を取り込む']
];

/* ---------- メニュー・初期設定 ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('検収アプリ')
    .addItem('初期設定', 'setup')
    .addSeparator()
    .addItem('TOKIUMのAPIキーを登録', 'registerApiKey')
    .addItem('請求書を取り込む', 'importInvoicesMenu')
    .addItem('毎時の取り込みをオンにする', 'enableHourlyImport')
    .addSeparator()
    .addItem('架空のデータを入れる', 'seedSample')
    .addToUi();
}

function setup() {
  var ss = SpreadsheetApp.getActive();
  ensureSheet_(ss, SHEET.RINGI, RINGI_HEADERS);
  ensureSheet_(ss, SHEET.INVOICE, INVOICE_HEADERS);
  ensureKenshuSheet_(ss);
  var st = ss.getSheetByName(SHEET.SETTINGS);
  if (!st) {
    st = ss.insertSheet(SHEET.SETTINGS);
    st.getRange(1, 1, 1, 3).setValues([['項目', '値', '説明']]).setFontWeight('bold');
    st.getRange(2, 1, DEFAULT_SETTINGS.length, 3).setValues(DEFAULT_SETTINGS);
    st.getRange('B3').setValue(Session.getActiveUser().getEmail());
    st.setColumnWidth(2, 320);
    st.getRange('B:B').setWrap(true);
  } else {
    /* あとから増えた設定項目を足す */
    var have = st.getRange(1, 1, Math.max(st.getLastRow(), 1), 1).getValues().map(function (r) { return String(r[0]); });
    DEFAULT_SETTINGS.forEach(function (d) { if (have.indexOf(d[0]) < 0) st.appendRow(d); });
  }
  SpreadsheetApp.getUi().alert('初期設定が終わりました。');
}

function ensureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** 検収タブ：前の試作（稟議ごと）の形なら、見出しを今の形に作り直す */
function ensureKenshuSheet_(ss) {
  var sh = ss.getSheetByName(SHEET.KENSHU);
  if (sh && sh.getLastRow() > 0 && String(sh.getRange(1, 2).getValue()) !== '請求書ID') {
    sh.setName('検収（旧）');
    sh = null;
  }
  return ensureSheet_(ss, SHEET.KENSHU, KENSHU_HEADERS);
}

function seedSample() {
  var me = Session.getActiveUser().getEmail();
  var ss = SpreadsheetApp.getActive();
  var r = ss.getSheetByName(SHEET.RINGI);
  var ringi = [
    ['R-TEST-001', 'Yunth 年末キャンペーンの広告制作', me, '小川誠', 'Yunth', '株式会社サンプル広告', 800000, '2026-12-01', '', '承認済み'],
    ['R-TEST-002', 'Brighte 商品撮影（毎月）', me, '小川誠', 'Brighte', 'フォトスタジオ例', 150000, '2026-11-20', '', '承認済み'],
    ['R-TEST-003', 'コーポレートサイト改修', 'someone@ai-robotics.co.jp', '別の人', '共通・未配賦', 'Web制作例', 1200000, '2026-11-28', '', '承認済み'],
    ['R-TEST-004', 'NIJI PROTEIN パッケージデザイン', me, '小川誠', 'NIJI PROTEIN', 'デザイン事務所例', 300000, '2026-12-05', '', '承認済み']
  ];
  r.getRange(r.getLastRow() + 1, 1, ringi.length, ringi[0].length).setValues(ringi);
  var inv = ensureSheet_(ss, SHEET.INVOICE, INVOICE_HEADERS);
  var rows = [
    ['TEST-INV-1', 'INV-1001', '株式会社サンプル広告', 880000, '2026-12-31', '承認済み', me, '小川誠', 'R-TEST-001', '', ''],
    ['TEST-INV-2', 'INV-1002', 'フォトスタジオ例', 55000, '2026-12-31', '申請中', me, '小川誠', 'R-TEST-002', '', ''],
    ['TEST-INV-3', 'INV-1003', 'フォトスタジオ例', 55000, '2027-01-31', '申請中', me, '小川誠', 'R-TEST-002', '', ''],
    ['TEST-INV-4', 'INV-1004', 'デザイン事務所例', 440000, '2027-01-31', '申請中', me, '小川誠', 'R-TEST-004,R-TEST-001', '', ''],
    ['TEST-INV-5', 'INV-1005', '稟議なしの取引先例', 22000, '2026-12-31', '申請中', me, '小川誠', '', '', ''],
    ['TEST-INV-6', 'INV-1006', 'Web制作例', 660000, '2026-12-31', '承認済み', 'someone@ai-robotics.co.jp', '別の人', 'R-TEST-003', '', '']
  ];
  upsertRows_(inv, rows);
  SpreadsheetApp.getUi().alert('架空の稟議4件と請求書6件を入れました。');
}

/* ---------- 設定 ---------- */

function settingsRaw_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET.SETTINGS);
  var vals = sh ? sh.getDataRange().getValues() : [];
  var s = {};
  for (var i = 1; i < vals.length; i++) s[String(vals[i][0]).trim()] = String(vals[i][1]);
  return s;
}

function settings_() {
  var s = settingsRaw_();
  var map = {};
  String(s['ブランド対応'] || '').split('\n').forEach(function (line) {
    var p = line.split('→');
    if (p.length === 2) map[p[0].trim()] = p[1].trim();
  });
  return {
    periodFolderId: (s['期フォルダID'] || '').trim(),
    admins: String(s['管理者メール'] || '').split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(String),
    brandMap: map,
    fallback: (s['対応がないとき'] || '06.全社共通費').trim()
  };
}

function me_() {
  return String(Session.getActiveUser().getEmail() || '').toLowerCase();
}

/* ---------- ウェブアプリ ---------- */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('検収・成果物')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function rows_(name) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) return [];
  var vals = sh.getDataRange().getValues();
  var head = vals.shift() || [];
  return vals.filter(function (r) { return r[0] !== ''; }).map(function (r) {
    var o = {};
    head.forEach(function (h, i) {
      var v = r[i];
      o[h] = v instanceof Date ? Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy-MM-dd HH:mm') : v;
    });
    return o;
  });
}

function splitNos_(s) {
  return String(s || '').split(',').map(function (x) { return x.trim(); }).filter(String);
}

/** 請求書と、結びついた稟議・検収をまとめる */
function invoiceView_(inv, ringiByNo, kenshuById) {
  var nos = splitNos_(inv['稟議番号']);
  var ringi = nos.map(function (no) {
    var r = ringiByNo[no];
    return r ? { no: no, title: r['申請名'], requester: r['申請者'], requesterEmail: String(r['申請者メール']).toLowerCase(), brand: r['ブランド'], url: r['TOKIUMのURL'] }
             : { no: no, title: '（稟議が見つかりません）', requester: '', requesterEmail: '', brand: '', url: '' };
  });
  var ks = kenshuById[String(inv['請求書ID'])] || [];
  return {
    id: String(inv['請求書ID']), number: String(inv['請求書番号']), supplier: inv['取引先'], amount: inv['金額'],
    dueAt: String(inv['支払期日']).slice(0, 10), status: inv['状態'], url: inv['請求書のURL'],
    chargeEmails: splitNos_(String(inv['担当者メール']).toLowerCase()), charge: inv['担当者'],
    ringi: ringi,
    kenshu: ks.map(function (k) {
      return { at: k['日時'], n: k['回'], by: k['検収した人'], files: k['ファイル名'], folder: k['フォルダURL'], memo: k['メモ'] };
    })
  };
}

/** 見てよいか：管理者・請求書の担当者・結びついた稟議の申請者 */
function canSeeView_(v, email, admins) {
  if (admins.indexOf(email) >= 0) return true;
  if (v.chargeEmails.indexOf(email) >= 0) return true;
  return v.ringi.some(function (r) { return r.requesterEmail === email; });
}

function allViews_() {
  var ringiByNo = {};
  rows_(SHEET.RINGI).forEach(function (r) { ringiByNo[String(r['申請番号'])] = r; });
  var kenshuById = {};
  rows_(SHEET.KENSHU).forEach(function (k) { (kenshuById[String(k['請求書ID'])] = kenshuById[String(k['請求書ID'])] || []).push(k); });
  return rows_(SHEET.INVOICE).map(function (inv) { return invoiceView_(inv, ringiByNo, kenshuById); });
}

/** 画面の一覧 */
function getBoard() {
  var st = settings_();
  var email = me_();
  var isAdmin = st.admins.indexOf(email) >= 0;
  var list = allViews_().filter(function (v) { return canSeeView_(v, email, st.admins); });
  return { me: email, isAdmin: isAdmin, list: list };
}

function findView_(id) {
  var v = allViews_().filter(function (x) { return x.id === String(id); })[0];
  if (!v) throw new Error('請求書が見つかりません：' + id);
  var st = settings_();
  if (!canSeeView_(v, me_(), st.admins)) throw new Error('この請求書は検収できません');
  return v;
}

/** 保存先：最初に結びついた稟議のブランドと稟議フォルダ。稟議がなければ既定のフォルダに請求書番号で */
function destOf_(v, st) {
  var first = v.ringi.filter(function (r) { return r.brand; })[0];
  var brandFolder = first ? (st.brandMap[String(first.brand)] || st.fallback) : st.fallback;
  var parentName = first ? first.no + ' ' + first.title : '稟議なし';
  return { brandFolder: brandFolder, parentName: parentName, leafName: '請求書 ' + (v.number || v.id) };
}

/** 検収を始める：保存先フォルダを用意して返す */
function startKenshu(id) {
  var v = findView_(id);
  var st = settings_();
  if (!st.periodFolderId) throw new Error('設定の「期フォルダID」が空です');
  var d = destOf_(v, st);
  var period = DriveApp.getFolderById(st.periodFolderId);
  var leaf = childFolder_(childFolder_(childFolder_(period, d.brandFolder), d.parentName), d.leafName);
  return { folderId: leaf.getId(), path: period.getName() + ' › ' + d.brandFolder + ' › ' + d.parentName + ' › ' + d.leafName };
}

/** ファイルを1つ保存する（画面から1件ずつ送る） */
function uploadFile(folderId, name, mime, b64) {
  var folder = DriveApp.getFolderById(folderId);
  var blob = Utilities.newBlob(Utilities.base64Decode(b64), mime || 'application/octet-stream', name);
  return folder.createFile(blob).getName();
}

/** 検収を記録する */
function finishKenshu(id, folderId, fileNames, memo) {
  var v = findView_(id);
  if (!fileNames || !fileNames.length) throw new Error('成果物のファイルを1つ以上入れてください');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var n = rows_(SHEET.KENSHU).filter(function (k) { return String(k['請求書ID']) === v.id; }).length + 1;
    var folder = DriveApp.getFolderById(folderId);
    SpreadsheetApp.getActive().getSheetByName(SHEET.KENSHU).appendRow([
      new Date(), v.id, v.number, v.ringi.map(function (r) { return r.no; }).join(','), n, me_(),
      fileNames.length, fileNames.join('\n'), folder.getUrl(), memo || ''
    ]);
    return { n: n, folder: folder.getUrl() };
  } finally {
    lock.releaseLock();
  }
}

function childFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
