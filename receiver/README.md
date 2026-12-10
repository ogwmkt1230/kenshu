# TOKIUM Webhook の受け口（Cloud Run）

TOKIUM 共通ワークフローの Webhook を受けて、検収アプリのスプレッドシートの「稟議」タブに書き込む。
稟議が申請・承認・差し戻し・取り下げされるたびに、その稟議の行ができる／更新される。

## 動き
1. TOKIUM が `POST /webhook` に知らせを送る
2. 署名を確かめる（Standard Webhooks の Ed25519・`v1a`。公開鍵は `https://workflow.keihi.com/api/webhook/public_keys` から取る。秘密の文字列は預からない）。5分より古い知らせは受けない
3. 「② お金を使う前に（稟議）」「③ 稟議の金額・期間を変える」の申請だけを拾い、「稟議」タブに書く
   - 申請番号（`readable_request_id`）・申請名・申請者・ブランド・取引先・金額・承認日（日本時間）・URL・状態
   - 後ろの3列（申請ID・版・通知時刻）で新旧を判定する。届く順番は保証されないので、古い知らせでは上書きしない
4. 書けたら 200。書けなかったら 500 を返し、TOKIUM に再送してもらう

| 受け取るイベント | 稟議タブの状態 |
|---|---|
| request.submitted / resubmitted | 申請中 |
| request.approval_request_approved | 申請中（途中のステップ） |
| request.approved | 承認済み（承認日が入る） |
| request.sent_back | 差し戻し（前のステップへの差し戻しは申請中のまま） |
| request.withdrawn | 取り下げ |
| request.commented | 何もしない |

## 環境変数
| 名前 | 中身 |
|---|---|
| `SPREADSHEET_ID` | 検収アプリのスプレッドシートのID（必須） |
| `SHEET_NAME` | 書き込むタブ（既定：稟議） |
| `FORM_IDS` | 拾うフォームID（カンマ区切り。既定：② と ③） |

## 初めて載せる手順（Google Cloud を使ったことがない場合）

### 1. プロジェクトを作る（ブラウザ）
1. https://console.cloud.google.com を会社のアカウントで開く
2. 上の「プロジェクトを選択」→「新しいプロジェクト」。名前は例として `kenshu-webhook`、組織は `ai-robotics.co.jp`
3. 「お支払い」でクレジットカードなどの請求先アカウントをつなぐ（この受け口は無料枠に収まる見込み）

### 2. Cloud Shell で準備する（ブラウザ右上の「>_」）
```bash
gcloud config set project kenshu-webhook
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com sheets.googleapis.com
gcloud iam service-accounts create kenshu-webhook --display-name="検収アプリ Webhook 受け口"
```
サービスアカウントのメールは `kenshu-webhook@kenshu-webhook.iam.gserviceaccount.com` になる。

### 3. スプレッドシートを共有する
検収アプリのスプレッドシートを、上のサービスアカウントのメールに **編集者** で共有する。
外部共有の制限で止められたら、管理者に `iam.gserviceaccount.com` への共有を許可してもらう。

### 4. 載せる（Cloud Shell）
```bash
gh auth login            # 非公開リポジトリなので GitHub にログイン
gh repo clone ogwmkt1230/kenshu && cd kenshu
gcloud run deploy kenshu-webhook \
  --source receiver \
  --region asia-northeast1 \
  --service-account kenshu-webhook@kenshu-webhook.iam.gserviceaccount.com \
  --allow-unauthenticated \
  --max-instances 1 --concurrency 1 --memory 256Mi \
  --set-env-vars SPREADSHEET_ID=ここにスプレッドシートのID
```
- 最後に出る `Service URL`（`https://kenshu-webhook-xxxx.a.run.app`）を控える
- `--allow-unauthenticated` は TOKIUM のサーバーが送れるようにするため。中身は署名で守る
- 「allUsers を追加できない」というエラーは組織の設定（ドメイン制限）。管理者に、このサービスだけ例外にしてもらう
- `--max-instances 1 --concurrency 1` は、同じ稟議の知らせが同時に来ても書き込みがぶつからないようにするため

### 4-2. 古い版を自動で消す（最初の1回だけ）
デプロイのたびに、コードを固めた箱（コンテナイメージ）が Artifact Registry の `cloud-run-source-deploy` に1つずつたまる。
最新の3つだけ残し、それより古く30日たったものを消すルールを付ける（Cloud Shell）：
```bash
cat > cleanup.json <<'EOF'
[
  {"name": "keep-latest-3", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 3}},
  {"name": "delete-older-30d", "action": {"type": "Delete"}, "condition": {"tagState": "any", "olderThan": "30d"}}
]
EOF
gcloud artifacts repositories set-cleanup-policies cloud-run-source-deploy \
  --location asia-northeast1 --policy cleanup.json --no-dry-run
```
- 「残す」ルールが「消す」ルールより優先されるので、いま動いている版と直前の版は消えない
- 予算アラート（「お支払い › 予算とアラート」で月500円など）も付けておくと、使いすぎにすぐ気づける

### 5. TOKIUM に登録する
TOKIUM の「システム設定 › Webhook › Webhook を追加」で
- 送信先 URL：`<Service URL>/webhook`
- イベント：申請・再申請・取り下げ・差し戻し・承認ステップ承認・申請承認完了

### 6. 確かめる
テスト用の稟議を出して承認し、「稟議」タブに行ができるか見る。うまくいかないときはログを見る：
```bash
gcloud run services logs read kenshu-webhook --region asia-northeast1 --limit 50
```

## 更新するとき
Cloud Shell で `git pull` してから、4 の `gcloud run deploy` をもう一度実行する。

## テスト
`node receiver/test/receiver.test.js`（リポジトリ全体は `node tests/run.js`）
