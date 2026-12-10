# 検収・成果物アプリ（試作）

TOKIUMで承認された稟議に、成果物を付けて「検収」を記録するGASのウェブアプリ。
要件を固めるための試作で、のちに Logi App へ移す想定（設計は「依頼チケットツール Logi App移行 設計書」の「TOKIUM連携：検収と成果物」）。

## アプリ
https://script.google.com/a/macros/ai-robotics.co.jp/s/AKfycbzLDkPMF3K6fF6ED2uz0c8KhiL-EknCCBvsRzNZdPoMtzJT4_5JgWSGtFvTD6HVE2dDfw/exec

## できること
- 稟議の一覧（管理者は全部、それ以外は自分が申請した稟議だけ）
- 稟議ごとに何回でも検収できる。成果物は
  `管理本部 › 03.稟議 › 01.成果物 › 2027年３月期 › ブランド › 申請番号 申請名` に保存
- 検収の記録はシートの「検収」タブ。TOKIUMへのコメントは今は付けない

## シート
| タブ | 中身 |
|---|---|
| 稟議 | 申請番号・申請名・申請者メール・ブランドなど。今は架空データ（メニュー「架空の稟議を入れる」） |
| 検収 | 日時・申請番号・回・検収した人・ファイル・フォルダURL・メモ |
| 設定 | 期フォルダID・管理者メール・ブランド対応（TOKIUMのブランド→フォルダ名） |

## 初めて動かす
反映先のスクリプトIDは `deploy/target.json` にある（`1pT6bjeTIiECrGQvIjcr1OMbdZ47AIEcS-k5pPWBUX5Cis_2i8uijfPYy`）。
1. GitHub の Settings → Secrets and variables → Actions に `CLASPRC_JSON`（Secret）を登録し、Actions の「Run workflow」で反映する
2. スプレッドシートを開き直し、メニュー「検収アプリ › 初期設定」「架空の稟議を入れる」
3. Apps Script で「デプロイ › 新しいデプロイ › ウェブアプリ」（自分として実行・組織内の全員）。出たデプロイIDを `deploy/target.json` の `deploymentId` に入れると、以後は push のたびに画面も更新される

## 開発
- `node tests/run.js` でテスト（サーバー側の関数と、画面スクリプトの「//」チェック）
- GAS は画面のスクリプト中の `//` 以降を消すので、Index.html のスクリプトでは `//` を使わない（コメントは `/* */`）
