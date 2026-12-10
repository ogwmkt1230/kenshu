/**
 * 検収・成果物アプリ（試作）
 * - 稟議ごとに「検収」を何回でも付けられる
 * - 成果物は「01.成果物 › 期フォルダ › ブランドフォルダ › 申請番号 申請名」に保存
 * - ウェブアプリは「自分として実行」「組織内の全員」でデプロイする
 */

var SHEET = { RINGI: '稟議', KENSHU: '検収', SETTINGS: '設定' };

var RINGI_HEADERS = ['申請番号', '申請名', '申請者メール', '申請者', 'ブランド', '取引先', '金額（税抜）', '承認日', 'TOKIUMのURL', '状態'];
var KENSHU_HEADERS = ['日時', '申請番号', '回', '検収した人', 'ファイル数', 'ファイル名', 'フォルダURL', 'メモ'];

var DEFAULT_SETTINGS = [
  ['期フォルダID', '1LfxguX-faiIRa3HfajjbueY2i-N9ZJpv', '「01.成果物」の下の今期のフォルダ（2027年３月期）'],
  ['管理者メール', '', '全部の稟議を見られる人。カンマ区切り'],
  ['ブランド対応', 'Yunth→01.Yunth\nBrighte→02.Brighte\nStraine→03.Straine\nLOEM TOKYO→04.LOEM\nNIJI PROTEIN→05.事業部共通費\n17skin→05.事業部共通費\nブランド事業部→05.事業部共通費\n共通・未配賦→06.全社共通費', 'TOKIUMのブランド→フォルダ名。1行に1つ'],
  ['対応がないとき', '06.全社共通費', 'ブランド対応にないときに使うフォルダ名']
];

/* ---------- メニュー・初期設定 ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('検収アプリ')
    .addItem('初期設定', 'setup')
    .addItem('架空の稟議を入れる', 'seedSample')
    .addToUi();
}

function setup() {
  var ss = SpreadsheetApp.getActive();
  ensureSheet_(ss, SHEET.RINGI, RINGI_HEADERS);
  ensureSheet_(ss, SHEET.KENSHU, KENSHU_HEADERS);
  var st = ss.getSheetByName(SHEET.SETTINGS);
  if (!st) {
    st = ss.insertSheet(SHEET.SETTINGS);
    st.getRange(1, 1, 1, 3).setValues([['項目', '値', '説明']]).setFontWeight('bold');
    st.getRange(2, 1, DEFAULT_SETTINGS.length, 3).setValues(DEFAULT_SETTINGS);
    st.getRange('B3').setValue(Session.getActiveUser().getEmail());
    st.setColumnWidth(2, 320);
    st.getRange('B:B').setWrap(true);
  }
  SpreadsheetApp.getUi().alert('初期設定が終わりました。「架空の稟議を入れる」で試せます。');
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

function seedSample() {
  var me = Session.getActiveUser().getEmail();
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET.RINGI);
  var rows = [
    ['R-TEST-001', 'Yunth 年末キャンペーンの広告制作', me, '小川誠', 'Yunth', '株式会社サンプル広告', 800000, '2026-12-01', '', '承認済み'],
    ['R-TEST-002', 'Brighte 商品撮影（毎月）', me, '小川誠', 'Brighte', 'フォトスタジオ例', 150000, '2026-11-20', '', '承認済み'],
    ['R-TEST-003', 'コーポレートサイト改修', 'someone@ai-robotics.co.jp', '別の人', '共通・未配賦', 'Web制作例', 1200000, '2026-11-28', '', '承認済み'],
    ['R-TEST-004', 'NIJI PROTEIN パッケージデザイン', me, '小川誠', 'NIJI PROTEIN', 'デザイン事務所例', 300000, '2026-12-05', '', '承認済み']
  ];
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  SpreadsheetApp.getUi().alert('架空の稟議を4件入れました。');
}

/* ---------- 設定 ---------- */

function settings_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET.SETTINGS);
  var vals = sh.getDataRange().getValues();
  var s = {};
  for (var i = 1; i < vals.length; i++) s[String(vals[i][0]).trim()] = String(vals[i][1]);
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
  var vals = sh.getDataRange().getValues();
  var head = vals.shift();
  return vals.filter(function (r) { return r[0] !== ''; }).map(function (r) {
    var o = {};
    head.forEach(function (h, i) {
      var v = r[i];
      o[h] = v instanceof Date ? Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy-MM-dd HH:mm') : v;
    });
    return o;
  });
}

/** 画面の一覧。管理者は全部、それ以外は自分の稟議だけ */
function getBoard() {
  var st = settings_();
  var email = me_();
  var isAdmin = st.admins.indexOf(email) >= 0;
  var kenshu = rows_(SHEET.KENSHU);
  var byNo = {};
  kenshu.forEach(function (k) {
    (byNo[k['申請番号']] = byNo[k['申請番号']] || []).push(k);
  });
  var list = rows_(SHEET.RINGI)
    .filter(function (r) { return isAdmin || String(r['申請者メール']).toLowerCase() === email; })
    .map(function (r) {
      var ks = byNo[r['申請番号']] || [];
      return {
        no: String(r['申請番号']), title: r['申請名'], requester: r['申請者'], requesterEmail: r['申請者メール'],
        brand: r['ブランド'], supplier: r['取引先'], amount: r['金額（税抜）'], approvedAt: String(r['承認日']).slice(0, 10),
        url: r['TOKIUMのURL'], kenshu: ks.map(function (k) {
          return { at: k['日時'], n: k['回'], by: k['検収した人'], files: k['ファイル名'], folder: k['フォルダURL'], memo: k['メモ'] };
        })
      };
    });
  return { me: email, isAdmin: isAdmin, list: list };
}

/** 検収を始める：保存先フォルダを用意して返す */
function startKenshu(no) {
  var r = findRingi_(no);
  if (!canSee_(r)) throw new Error('この稟議は検収できません');
  var st = settings_();
  if (!st.periodFolderId) throw new Error('設定の「期フォルダID」が空です');
  var period = DriveApp.getFolderById(st.periodFolderId);
  var brandName = st.brandMap[String(r['ブランド'])] || st.fallback;
  var brand = childFolder_(period, brandName);
  var folder = childFolder_(brand, String(r['申請番号']) + ' ' + String(r['申請名']));
  return { folderId: folder.getId(), path: period.getName() + ' › ' + brandName + ' › ' + folder.getName() };
}

/** ファイルを1つ保存する（画面から1件ずつ送る） */
function uploadFile(folderId, name, mime, b64) {
  var folder = DriveApp.getFolderById(folderId);
  var blob = Utilities.newBlob(Utilities.base64Decode(b64), mime || 'application/octet-stream', name);
  var f = folder.createFile(blob);
  return f.getName();
}

/** 検収を記録する */
function finishKenshu(no, folderId, fileNames, memo) {
  var r = findRingi_(no);
  if (!canSee_(r)) throw new Error('この稟議は検収できません');
  if (!fileNames || !fileNames.length) throw new Error('成果物のファイルを1つ以上入れてください');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var n = rows_(SHEET.KENSHU).filter(function (k) { return String(k['申請番号']) === String(no); }).length + 1;
    var folder = DriveApp.getFolderById(folderId);
    SpreadsheetApp.getActive().getSheetByName(SHEET.KENSHU).appendRow([
      new Date(), String(no), n, me_(), fileNames.length, fileNames.join('\n'), folder.getUrl(), memo || ''
    ]);
    return { n: n, folder: folder.getUrl() };
  } finally {
    lock.releaseLock();
  }
}

function findRingi_(no) {
  var r = rows_(SHEET.RINGI).filter(function (x) { return String(x['申請番号']) === String(no); })[0];
  if (!r) throw new Error('稟議が見つかりません：' + no);
  return r;
}

function canSee_(r) {
  var email = me_();
  return settings_().admins.indexOf(email) >= 0 || String(r['申請者メール']).toLowerCase() === email;
}

function childFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
