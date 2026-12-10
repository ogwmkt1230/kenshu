# 検収・成果物アプリ（試作）

TOKIUMに届いた請求書に、成果物を付けて「検収」を記録するGASのウェブアプリ。
要件を固めるための試作で、のちに Logi App へ移す想定（設計は「依頼チケットツール Logi App移行 設計書」の「TOKIUM連携：検収と成果物」）。

## アプリ
https://script.google.com/a/macros/ai-robotics.co.jp/s/AKfycbzLDkPMF3K6fF6ED2uz0c8KhiL-EknCCBvsRzNZdPoMtzJT4_5JgWSGtFvTD6HVE2dDfw/exec

## できること
- TOKIUMインボイスの請求書を取り込み（請求書取得API）、**請求書ごと**に検収する。同じ請求書に何回でも検収できる
- 請求書と稟議は、請求書の**明細の「発注書番号」に入れた稟議番号**で結びつける（1枚を複数の稟議に分けるときは、明細ごとに別の稟議番号）
- 見える人：管理者は全部。それ以外は、請求書の担当者か、結びついた稟議の申請者
- 成果物は `管理本部 › 03.稟議 › 01.成果物 › 2027年３月期 › ブランド › 稟議番号 申請名 › 請求書 請求書番号` に保存。稟議がないときは `06.全社共通費 › 稟議なし`
- 検収の記録はシートの「検収」タブ。TOKIUMへのコメントは今は付けない（標準APIにコメントの機能がない）

## シート
| タブ | 中身 |
|---|---|
| 請求書 | TOKIUMから取り込んだ請求書（メニュー「請求書を取り込む」、または毎時） |
| 稟議 | 申請番号・申請名・申請者メール・ブランドなど。TOKIUMのWebhookを Cloud Run の受け口（`receiver/`）が受けて書き込む。試すだけなら架空データ |
| 検収 | 日時・請求書・稟議番号・回・検収した人・ファイル・フォルダURL・メモ |
| 設定 | 期フォルダID・管理者メール・ブランド対応・取り込む期間 |

## TOKIUMのAPI
- 請求書取得API `GET /api/v2/payment_requests/reports`（申請中・承認済み・支払処理済みを、設定の日数ぶん更新日時でさかのぼって取る）
- APIキーはメニュー「TOKIUMのAPIキーを登録」でスクリプトプロパティ `TOKIUM_API_KEY` に保存する。リポジトリには入れない

## 初めて動かす
反映先のスクリプトIDは `deploy/target.json` にある（`1pT6bjeTIiECrGQvIjcr1OMbdZ47AIEcS-k5pPWBUX5Cis_2i8uijfPYy`）。
1. GitHub の Settings → Secrets and variables → Actions に `CLASPRC_JSON`（Secret）を登録し、Actions の「Run workflow」で反映する
2. スプレッドシートを開き直し、メニュー「検収アプリ › 初期設定」。試すだけなら「架空のデータを入れる」、本物は「TOKIUMのAPIキーを登録」→「請求書を取り込む」→「毎時の取り込みをオンにする」
3. Apps Script で「デプロイ › 新しいデプロイ › ウェブアプリ」（自分として実行・組織内の全員）。出たデプロイIDを `deploy/target.json` の `deploymentId` に入れると、以後は push のたびに画面も更新される

## 稟議の受け口（Cloud Run）
TOKIUM 共通ワークフローの Webhook を受けて「稟議」タブに書き込む。作り方・載せ方は [receiver/README.md](receiver/README.md)。

## 開発
- `node tests/run.js` でテスト（GAS のサーバー側の関数、画面スクリプトの「//」チェック、受け口）
- GAS は画面のスクリプト中の `//` 以降を消すので、Index.html のスクリプトでは `//` を使わない（コメントは `/* */`）
