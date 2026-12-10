'use strict';
/*
 * Webhook の申請 → 検収アプリの「稟議」タブの1行
 */

/* 「稟議」タブの列。先頭10列は検収アプリ（GAS）と同じ。後ろ3列は受け口が新旧の判定に使う */
const RINGI_HEADERS = ['申請番号', '申請名', '申請者メール', '申請者', 'ブランド', '取引先', '金額（税抜）', '承認日', 'TOKIUMのURL', '状態', '申請ID', '版', '通知時刻'];

const STATUS_LABEL = { SUBMITTED: '申請中', APPROVED: '承認済み', SENT_BACK: '差し戻し', WITHDRAWN: '取り下げ' };

/* 受け取って「稟議」タブに反映するイベント（コメントは状態を変えないので除く） */
const HANDLED_TYPES = new Set([
  'request.submitted',
  'request.resubmitted',
  'request.withdrawn',
  'request.sent_back',
  'request.approval_request_approved',
  'request.approved'
]);

function fieldOf(fields, pred) {
  return (fields || []).find(pred) || null;
}

/** ISO の日時 → 日本時間の yyyy-MM-dd */
function jstDate(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const j = new Date(d.getTime() + 9 * 3600 * 1000);
  return j.toISOString().slice(0, 10);
}

/**
 * @param {object} payload Webhook の本文（type, timestamp, data.request）
 * @param {{formIds: string[]}} opts 拾うフォームのID
 * @returns {null | {key: string, version: number, at: string, row: any[]}} 対象外なら null
 */
function ringiRowOf(payload, opts) {
  if (!payload || !HANDLED_TYPES.has(payload.type)) return null;
  const req = payload.data && payload.data.request;
  if (!req || !req.readable_request_id) return null;
  const formId = (req.form && req.form.id) || (req.document && req.document.form_id) || '';
  if (opts && opts.formIds && opts.formIds.length && opts.formIds.indexOf(formId) < 0) return null;

  const doc = req.document || {};
  const fields = doc.fields || [];
  const brand = fieldOf(fields, (f) => /ブランド/.test(f.label || ''));
  const supplier = fieldOf(fields, (f) => f.input_type === 'supplier');
  const amount = fieldOf(fields, (f) => f.key === 'tax_exclusive_amount');
  const requester = req.requester || {};

  const approvedAt = req.status === 'APPROVED'
    ? jstDate(payload.type === 'request.approved' ? payload.timestamp : req.updated_at)
    : '';

  const row = [
    String(req.readable_request_id),
    doc.title || '',
    requester.user_email || doc.author_email || '',
    requester.user_name || doc.author_name || '',
    brand ? (brand.name || brand.value || '') : '',
    supplier ? (supplier.name || supplier.value || '') : '',
    amount && amount.value !== '' ? Number(amount.value) : '',
    approvedAt,
    req.detail_url || '',
    STATUS_LABEL[req.status] || req.status || '',
    req.id || '',
    Number(req.version || 0),
    payload.timestamp || ''
  ];
  return { key: row[0], version: row[11], at: row[12], row };
}

/**
 * 今ある行より新しい知らせか（届く順番は保証されない）。
 * 版が大きいほど新しい。同じ版なら timestamp が新しいほど新しい。同じなら上書きしてよい（再送）。
 */
function isNewer(incoming, existing) {
  if (!existing) return true;
  const ev = Number(existing.version || 0);
  if (incoming.version !== ev) return incoming.version > ev;
  const a = Date.parse(incoming.at), b = Date.parse(existing.at);
  if (isNaN(b)) return true;
  if (isNaN(a)) return false;
  return a >= b;
}

module.exports = { RINGI_HEADERS, HANDLED_TYPES, STATUS_LABEL, ringiRowOf, isNewer, jstDate };
