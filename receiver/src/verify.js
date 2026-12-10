'use strict';
/*
 * TOKIUM 共通ワークフローの Webhook 署名の検証（Standard Webhooks / Ed25519 の v1a スキーム）
 * 署名対象は `${webhook-id}.${webhook-timestamp}.${body}`。
 * webhook-signature は `v1a,<base64>` をスペース区切りで1つ以上（鍵の切り替え中は新旧を併記）。
 */
const crypto = require('crypto');

const TOLERANCE_SEC = 5 * 60;

/** `v1a,xxx v1a,yyy` → v1a の署名（Buffer）の配列 */
function parseSignatures(header) {
  return String(header || '')
    .split(' ')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const i = s.indexOf(',');
      return i < 0 ? null : { scheme: s.slice(0, i), sig: s.slice(i + 1) };
    })
    .filter((x) => x && x.scheme === 'v1a' && x.sig)
    .map((x) => Buffer.from(x.sig, 'base64'));
}

/**
 * 署名を確かめる。
 * @param {{id: string, timestamp: string, signature: string}} headers webhook-* ヘッダ
 * @param {Buffer|string} rawBody 受け取ったままの本文
 * @param {string[]} publicKeysPem 公開鍵（PEM）の一覧
 * @param {number} [nowSec] 今の時刻（秒）。テスト用
 * @returns {{ok: boolean, reason?: string}}
 */
function verifyWebhook(headers, rawBody, publicKeysPem, nowSec) {
  const { id, timestamp, signature } = headers || {};
  if (!id || !timestamp || !signature) return { ok: false, reason: 'missing_headers' };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return { ok: false, reason: 'bad_timestamp' };
  const now = nowSec === undefined ? Math.floor(Date.now() / 1000) : nowSec;
  if (Math.abs(now - ts) > TOLERANCE_SEC) return { ok: false, reason: 'stale_timestamp' };
  const sigs = parseSignatures(signature);
  if (!sigs.length) return { ok: false, reason: 'no_v1a_signature' };
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const msg = Buffer.concat([Buffer.from(`${id}.${timestamp}.`, 'utf8'), body]);
  for (const pem of publicKeysPem || []) {
    let key;
    try { key = crypto.createPublicKey(pem); } catch (e) { continue; }
    for (const sig of sigs) {
      try { if (crypto.verify(null, msg, key, sig)) return { ok: true }; } catch (e) { /* 次の署名へ */ }
    }
  }
  return { ok: false, reason: 'signature_mismatch' };
}

module.exports = { verifyWebhook, parseSignatures, TOLERANCE_SEC };
