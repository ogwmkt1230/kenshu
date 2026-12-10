'use strict';
/*
 * スプレッドシートの「稟議」タブへの書き込み（Sheets API を直接呼ぶ。追加のライブラリなし）
 * Cloud Run ではメタデータサーバーからサービスアカウントのトークンを取る。
 */
const { RINGI_HEADERS, isNewer } = require('./map');

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets/';
const METADATA_TOKEN_URL = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

let cached = null;
async function accessToken(fetchImpl) {
  if (process.env.GOOGLE_ACCESS_TOKEN) return process.env.GOOGLE_ACCESS_TOKEN; /* 手元で試すとき */
  if (cached && cached.exp > Date.now() + 60000) return cached.token;
  const res = await fetchImpl(METADATA_TOKEN_URL, { headers: { 'Metadata-Flavor': 'Google' } });
  if (!res.ok) throw new Error('トークンを取れませんでした: ' + res.status);
  const j = await res.json();
  cached = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return cached.token;
}

function colLetter(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/**
 * 「稟議」タブに1行を反映する。新しい知らせでなければ何もしない。
 * @returns {Promise<'appended'|'updated'|'skipped'>}
 */
async function upsertRingi(item, { spreadsheetId, sheetName, fetchImpl = fetch }) {
  const token = await accessToken(fetchImpl);
  const auth = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const lastCol = colLetter(RINGI_HEADERS.length);
  const q = (r) => encodeURIComponent(`'${sheetName.replace(/'/g, "''")}'!${r}`);

  const getRes = await fetchImpl(`${SHEETS_BASE}${spreadsheetId}/values/${q(`A1:${lastCol}`)}`, { headers: auth });
  if (!getRes.ok) throw new Error('シートを読めませんでした: ' + getRes.status + ' ' + (await getRes.text()).slice(0, 300));
  const values = (await getRes.json()).values || [];

  /* 見出しが足りなければ書く（検収アプリが作った10列の見出しに、受け口用の3列を足す） */
  const header = values[0] || [];
  if (header.length < RINGI_HEADERS.length || RINGI_HEADERS.some((h, i) => header[i] !== h)) {
    await put(fetchImpl, auth, spreadsheetId, q(`A1:${lastCol}1`), [RINGI_HEADERS]);
  }

  let at = -1;
  for (let i = 1; i < values.length; i++) if (String(values[i][0]) === item.key) { at = i; break; }
  if (at >= 0) {
    const ex = values[at];
    if (!isNewer(item, { version: ex[11], at: ex[12] })) return 'skipped';
    const rowNo = at + 1;
    await put(fetchImpl, auth, spreadsheetId, q(`A${rowNo}:${lastCol}${rowNo}`), [item.row]);
    return 'updated';
  }
  const appRes = await fetchImpl(
    `${SHEETS_BASE}${spreadsheetId}/values/${q(`A1:${lastCol}`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    { method: 'POST', headers: auth, body: JSON.stringify({ values: [item.row] }) }
  );
  if (!appRes.ok) throw new Error('行を足せませんでした: ' + appRes.status + ' ' + (await appRes.text()).slice(0, 300));
  return 'appended';
}

async function put(fetchImpl, auth, spreadsheetId, range, values) {
  const res = await fetchImpl(`${SHEETS_BASE}${spreadsheetId}/values/${range}?valueInputOption=RAW`, {
    method: 'PUT', headers: auth, body: JSON.stringify({ values })
  });
  if (!res.ok) throw new Error('シートに書けませんでした: ' + res.status + ' ' + (await res.text()).slice(0, 300));
}

module.exports = { upsertRingi, colLetter };
