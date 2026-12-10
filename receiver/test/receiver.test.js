'use strict';
/* 受け口のテスト：node receiver/test/receiver.test.js */
const assert = require('assert');
const crypto = require('crypto');
const { Readable } = require('stream');
const { verifyWebhook, parseSignatures } = require('../src/verify');
const { ringiRowOf, isNewer, jstDate, RINGI_HEADERS } = require('../src/map');
const { createHandler } = require('../src/server');
const { upsertRingi, colLetter } = require('../src/sheets');

const FORM = '3c9599a9-65aa-4e17-9b2e-82c61a5da671';

/* --- テスト用の鍵と署名 --- */
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const pem = publicKey.export({ type: 'spki', format: 'pem' });
const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });
function sign(id, ts, body, key = privateKey) {
  return 'v1a,' + crypto.sign(null, Buffer.from(`${id}.${ts}.${body}`), key).toString('base64');
}

function payload(over = {}) {
  const req = Object.assign({
    id: 'req-uuid', readable_request_id: '123', status: 'APPROVED', version: 1,
    updated_at: '2026-12-10T05:00:00Z', detail_url: 'https://workflow.keihi.com/request/requests/req-uuid',
    requester: { user_id: 'u', department_id: 'd', user_name: '山田 太郎', user_email: 'yamada@x', department_name: '営業' },
    form: { id: FORM, name: '② お金を使う前に（稟議）' },
    document: {
      id: 'doc', title: 'Yunth 年末キャンペーンの広告制作', form_id: FORM, author_email: 'yamada@x', author_name: '山田 太郎',
      fields: [
        { label: '① 何を｜取引先', key: 'supplier', input_type: 'supplier', value: 'sup-id', name: '株式会社サンプル広告' },
        { label: '② いくら｜金額（税抜）', key: 'tax_exclusive_amount', input_type: 'number', value: '800000' },
        { label: '④ 予算｜ブランド', key: '', input_type: 'dropdown', value: 'Yunth' }
      ],
      line_items: []
    }
  }, over.request || {});
  return { type: over.type || 'request.approved', timestamp: over.timestamp || '2026-12-10T16:30:00Z', data: { request: req } };
}

(async () => {
  /* ========== 署名 ========== */
  const body = JSON.stringify(payload());
  const ts = '1765380000';
  const h = { id: 'msg_1', timestamp: ts, signature: sign('msg_1', ts, body) };
  assert.deepStrictEqual(verifyWebhook(h, body, [pem], Number(ts)), { ok: true });
  /* 鍵の切り替え中：新旧の鍵・署名が並んでも通る */
  assert.ok(verifyWebhook({ ...h, signature: 'v1a,AAAA ' + h.signature }, body, [other, pem], Number(ts)).ok);
  /* 本文が1文字でも違えば失敗 */
  assert.strictEqual(verifyWebhook(h, body + ' ', [pem], Number(ts)).reason, 'signature_mismatch');
  /* 別の鍵では失敗 */
  assert.strictEqual(verifyWebhook(h, body, [other], Number(ts)).reason, 'signature_mismatch');
  /* 5分より古い・未来すぎる時刻は失敗（リプレイ対策） */
  assert.strictEqual(verifyWebhook(h, body, [pem], Number(ts) + 301).reason, 'stale_timestamp');
  assert.strictEqual(verifyWebhook(h, body, [pem], Number(ts) - 301).reason, 'stale_timestamp');
  /* ヘッダが足りない・v1a がない */
  assert.strictEqual(verifyWebhook({ id: 'x', timestamp: ts }, body, [pem], Number(ts)).reason, 'missing_headers');
  assert.strictEqual(verifyWebhook({ ...h, signature: 'v1,abc' }, body, [pem], Number(ts)).reason, 'no_v1a_signature');
  assert.strictEqual(parseSignatures('v1a,QUJD v1,xyz  v1a,REVG').length, 2);

  /* ========== 変換 ========== */
  let item = ringiRowOf(payload(), { formIds: [FORM] });
  assert.deepStrictEqual(item.row, ['123', 'Yunth 年末キャンペーンの広告制作', 'yamada@x', '山田 太郎', 'Yunth', '株式会社サンプル広告', 800000,
    '2026-12-11', 'https://workflow.keihi.com/request/requests/req-uuid', '承認済み', 'req-uuid', 1, '2026-12-10T16:30:00Z']);
  assert.strictEqual(item.row.length, RINGI_HEADERS.length);
  /* 承認日は日本時間（16:30Z = 翌日 01:30 JST） */
  assert.strictEqual(jstDate('2026-12-10T14:59:59Z'), '2026-12-10');
  assert.strictEqual(jstDate('2026-12-10T15:00:00Z'), '2026-12-11');
  /* 申請中は承認日が空 */
  item = ringiRowOf(payload({ type: 'request.submitted', request: { status: 'SUBMITTED' } }), { formIds: [FORM] });
  assert.strictEqual(item.row[7], '');
  assert.strictEqual(item.row[9], '申請中');
  /* 対象外：コメント、ほかのフォーム、申請番号なし */
  assert.strictEqual(ringiRowOf(payload({ type: 'request.commented' }), { formIds: [FORM] }), null);
  assert.strictEqual(ringiRowOf(payload({ request: { form: { id: 'other' }, document: { form_id: 'other', fields: [] } } }), { formIds: [FORM] }), null);
  assert.strictEqual(ringiRowOf(payload({ request: { readable_request_id: undefined } }), { formIds: [FORM] }), null);

  /* ========== 新旧の判定（順番は保証されない） ========== */
  assert.ok(isNewer({ version: 2, at: '2026-01-01T00:00:00Z' }, { version: 1, at: '2026-12-01T00:00:00Z' }));
  assert.ok(!isNewer({ version: 1, at: '2026-12-31T00:00:00Z' }, { version: 2, at: '2026-01-01T00:00:00Z' }));
  assert.ok(isNewer({ version: 1, at: '2026-12-10T00:00:01Z' }, { version: 1, at: '2026-12-10T00:00:00Z' }));
  assert.ok(!isNewer({ version: 1, at: '2026-12-09T00:00:00Z' }, { version: 1, at: '2026-12-10T00:00:00Z' }));
  assert.ok(isNewer({ version: 1, at: '2026-12-10T00:00:00Z' }, { version: 1, at: '2026-12-10T00:00:00Z' }), '再送は上書きしてよい');
  assert.ok(isNewer({ version: 1, at: 'x' }, undefined));
  /* 検収アプリが手で入れた行（版・時刻が空）は上書きする */
  assert.ok(isNewer({ version: 1, at: '2026-12-10T00:00:00Z' }, { version: '', at: '' }));
  assert.strictEqual(colLetter(13), 'M');
  assert.strictEqual(colLetter(27), 'AA');

  /* ========== シートへの書き込み（Sheets API をまねる） ========== */
  process.env.GOOGLE_ACCESS_TOKEN = 'test-token';
  const sheet = { values: [['申請番号', '申請名']], calls: [] };
  const fakeSheets = async (url, opt = {}) => {
    const u = decodeURIComponent(url);
    sheet.calls.push((opt.method || 'GET') + ' ' + u);
    assert.strictEqual(opt.headers.Authorization, 'Bearer test-token');
    if (!opt.method) return { ok: true, json: async () => ({ values: sheet.values.map((r) => r.slice()) }) };
    const vals = JSON.parse(opt.body).values;
    if (opt.method === 'POST') { sheet.values.push(vals[0]); return { ok: true, json: async () => ({}) }; }
    const m = u.match(/!A(\d+):M\d+/);
    sheet.values[Number(m[1]) - 1] = vals[0];
    return { ok: true, json: async () => ({}) };
  };
  const opts = { spreadsheetId: 'SS', sheetName: '稟議', fetchImpl: fakeSheets };
  const a = ringiRowOf(payload({ type: 'request.submitted', request: { status: 'SUBMITTED' }, timestamp: '2026-12-10T01:00:00Z' }), { formIds: [FORM] });
  assert.strictEqual(await upsertRingi(a, opts), 'appended');
  assert.deepStrictEqual(sheet.values[0], RINGI_HEADERS, '見出しを足す');
  const b = ringiRowOf(payload(), { formIds: [FORM] });
  assert.strictEqual(await upsertRingi(b, opts), 'updated');
  assert.strictEqual(sheet.values[1][9], '承認済み');
  /* あとから古い知らせ（申請）が届いても戻さない */
  assert.strictEqual(await upsertRingi(a, opts), 'skipped');
  assert.strictEqual(sheet.values[1][9], '承認済み');
  assert.strictEqual(sheet.values.length, 2);
  assert.ok(sheet.calls[0].includes("'稟議'!A1:M"));

  /* ========== 受け口全体 ========== */
  const upserts = [];
  const logs = { info() {}, warn() {}, error() {} };
  let keyFetches = 0;
  const fakeFetch = async (url) => {
    keyFetches++;
    return { ok: true, json: async () => ({ public_keys: [{ algorithm: 'ed25519', pem, whpk: 'whpk_x' }] }) };
  };
  const handle = createHandler({
    env: { SPREADSHEET_ID: 'SS' }, fetchImpl: fakeFetch, log: logs,
    upsert: async (it) => { upserts.push(it); return 'appended'; }
  });
  async function call(method, url, headers, text) {
    const req = Readable.from(text ? [Buffer.from(text)] : []);
    Object.assign(req, { method, url, headers });
    let code, out;
    const res = { writeHead(c) { code = c; }, end(t) { out = t; } };
    await handle(req, res);
    return { code, out };
  }
  const now = String(Math.floor(Date.now() / 1000));
  const good = { 'webhook-id': 'msg_ok', 'webhook-timestamp': now, 'webhook-signature': sign('msg_ok', now, body) };
  let r = await call('POST', '/webhook', good, body);
  assert.deepStrictEqual(r, { code: 200, out: 'appended' });
  assert.strictEqual(upserts[0].key, '123');
  /* 署名が違えば 401、書き込まない。鍵は1回だけ取り直す */
  const before = keyFetches;
  r = await call('POST', '/webhook', { ...good, 'webhook-signature': sign('msg_ok', now, body + 'x') }, body);
  assert.strictEqual(r.code, 401);
  assert.strictEqual(keyFetches, before + 1);
  assert.strictEqual(upserts.length, 1);
  /* 対象外のイベントは 200 で受けて何もしない（再送させない） */
  const cbody = JSON.stringify(payload({ type: 'request.commented' }));
  r = await call('POST', '/webhook', { ...good, 'webhook-signature': sign('msg_ok', now, cbody) }, cbody);
  assert.deepStrictEqual(r, { code: 200, out: 'ignored' });
  /* シートに書けないときは 500（TOKIUM が再送する） */
  const failing = createHandler({ env: { SPREADSHEET_ID: 'SS' }, fetchImpl: fakeFetch, log: logs, upsert: async () => { throw new Error('boom'); } });
  const req2 = Readable.from([Buffer.from(body)]);
  Object.assign(req2, { method: 'POST', url: '/webhook', headers: good });
  let code2;
  await failing(req2, { writeHead(c) { code2 = c; }, end() {} });
  assert.strictEqual(code2, 500);
  /* ヘルスチェックと、ほかのパス */
  assert.strictEqual((await call('GET', '/', {}, '')).code, 200);
  assert.strictEqual((await call('GET', '/webhook', {}, '')).code, 404);
  /* SPREADSHEET_ID 未設定は 500 */
  const noCfg = createHandler({ env: {}, fetchImpl: fakeFetch, log: logs });
  const req3 = Readable.from([]);
  Object.assign(req3, { method: 'POST', url: '/webhook', headers: good });
  let code3;
  await noCfg(req3, { writeHead(c) { code3 = c; }, end() {} });
  assert.strictEqual(code3, 500);

  console.log('receiver tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
