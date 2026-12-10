'use strict';
/*
 * TOKIUM 共通ワークフローの Webhook を受けて、検収アプリの「稟議」タブに書き込む受け口（Cloud Run）
 *
 * 環境変数
 *   SPREADSHEET_ID   検収アプリのスプレッドシートのID（必須）
 *   SHEET_NAME       書き込むタブ名（既定：稟議）
 *   FORM_IDS         拾う申請フォームのID（カンマ区切り。既定：② 稟議 と ③ 金額・期間の変更）
 *   PUBLIC_KEYS_URL  署名を確かめる公開鍵の場所（既定：TOKIUM 共通ワークフロー）
 *   PORT             Cloud Run が決める
 */
const http = require('http');
const { verifyWebhook } = require('./verify');
const { ringiRowOf } = require('./map');
const { upsertRingi } = require('./sheets');

const DEFAULT_FORM_IDS = [
  '3c9599a9-65aa-4e17-9b2e-82c61a5da671', /* ② お金を使う前に（稟議） */
  'e144b394-ef9e-4814-9509-498f7605e092'  /* ③ 稟議の金額・期間を変える */
];

function config(env) {
  return {
    spreadsheetId: env.SPREADSHEET_ID || '',
    sheetName: env.SHEET_NAME || '稟議',
    formIds: (env.FORM_IDS ? env.FORM_IDS.split(',') : DEFAULT_FORM_IDS).map((s) => s.trim()).filter(Boolean),
    publicKeysUrl: env.PUBLIC_KEYS_URL || 'https://workflow.keihi.com/api/webhook/public_keys'
  };
}

/* 公開鍵は1時間とっておく。署名が合わないときは1回だけ取り直す（鍵の切り替えに追いつくため） */
function keyStore(url, fetchImpl) {
  let keys = null, at = 0;
  async function load() {
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error('公開鍵を取れませんでした: ' + res.status);
    const j = await res.json();
    keys = (j.public_keys || []).filter((k) => String(k.algorithm).toLowerCase() === 'ed25519').map((k) => k.pem);
    at = Date.now();
    return keys;
  }
  return {
    async get(force) {
      if (force || !keys || Date.now() - at > 3600 * 1000) return load();
      return keys;
    }
  };
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too_large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** 受け口の処理。テストから直接呼べるように、外から依存を渡せる形にしてある */
function createHandler({ env = process.env, fetchImpl = fetch, upsert = upsertRingi, log = console } = {}) {
  const cfg = config(env);
  const keys = keyStore(cfg.publicKeysUrl, fetchImpl);

  return async function handle(req, res) {
    const send = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); };
    try {
      if (req.method === 'GET' && (req.url === '/' || req.url === '/healthz')) return send(200, 'ok');
      if (req.method !== 'POST' || !req.url.startsWith('/webhook')) return send(404, 'not found');
      if (!cfg.spreadsheetId) { log.error('SPREADSHEET_ID が未設定です'); return send(500, 'not configured'); }

      const raw = await readBody(req, 1024 * 1024);
      const headers = {
        id: req.headers['webhook-id'],
        timestamp: req.headers['webhook-timestamp'],
        signature: req.headers['webhook-signature']
      };
      let v = verifyWebhook(headers, raw, await keys.get(false));
      if (!v.ok && v.reason === 'signature_mismatch') v = verifyWebhook(headers, raw, await keys.get(true));
      if (!v.ok) { log.warn(JSON.stringify({ msg: '署名の確認に失敗', reason: v.reason, id: headers.id })); return send(401, 'invalid signature'); }

      let payload;
      try { payload = JSON.parse(raw.toString('utf8')); } catch (e) { return send(400, 'bad json'); }

      const item = ringiRowOf(payload, { formIds: cfg.formIds });
      if (!item) { log.info(JSON.stringify({ msg: '対象外', type: payload.type, id: headers.id })); return send(200, 'ignored'); }

      const result = await upsert(item, { spreadsheetId: cfg.spreadsheetId, sheetName: cfg.sheetName, fetchImpl });
      log.info(JSON.stringify({ msg: '反映', result, type: payload.type, no: item.key, version: item.version, id: headers.id }));
      return send(200, result);
    } catch (e) {
      log.error(JSON.stringify({ msg: 'エラー', error: String(e && e.message || e) }));
      /* 2xx 以外を返すと TOKIUM が再送する */
      return send(e.status || 500, 'error');
    }
  };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  http.createServer(createHandler()).listen(port, () => console.log(`listening on ${port}`));
}

module.exports = { createHandler, config, DEFAULT_FORM_IDS };
