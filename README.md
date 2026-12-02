# KUEP-Logger

3D プリンターの使用予定と使用記録を、ブラウザから登録するためのサイトです。
登録すると共有の Google カレンダーに予定が入り、Google スプレッドシートに記録が残ります。

- 登録: https://aho-wono.github.io/KUEP-Logger/
- 使用履歴（だれでも見られる）: https://aho-wono.github.io/KUEP-Logger/history.html
- 管理ページ（管理者だけ。パスワードが要る）: `admin.html`（各ページの右上の「管理者」から開けます）。
  利用分析のほか、記録の編集・削除、選択肢（団体・使用者・フィラメントの種類・3DP の名前）の削除ができます
- カレンダー: [Google カレンダー](https://calendar.google.com/calendar/embed?src=4j9h5u08kqjfhe9faj31ui71i4%40group.calendar.google.com&ctz=Asia%2FTokyo)
  / [iCal](https://calendar.google.com/calendar/ical/4j9h5u08kqjfhe9faj31ui71i4%40group.calendar.google.com/public/basic.ics)

## 使い方

1. スライサー（Bambu Studio など）でスライスしたら、その画面のスクリーンショットを登録ページに貼り付けます（Ctrl+V・ドラッグ・選択）。
   フィラメントの種類・使用量（g / m）・造形時間・プリンターを読み取って欄に入れます。
   読み取りは端末の中で行い（[Tesseract.js](https://github.com/naptha/tesseract.js)）、画像は外に送りません。読めた欄は青くなるので、違っていたら直してください。
   登録画面の左には 3 日分（今日を真ん中に）の使用状況が出ます（3DP ごとに色分け）。空いているところを押すと、その日時が開始日時に入ります。
2. 団体と使用者を選びます。一度登録した団体・名前は選択肢に出ます（団体を選ぶと、その団体の人が出ます）。個人の利用は団体「-」。
   フィラメントの種類は選択式で、「その他」に入れた種類は次から選択肢に出ます。
   使う 3DP（P1S 1号機・P1S 2号機・P2S 3号機）も選択式で、「自由入力」した名前は次から選択肢に出ます。
   3DP の名前は「名前を編集」から変えたり、選択肢から外したりできます（全員で共通。名前を変えると過去の記録も新しい名前になります）。
3. 開始日時を確かめて登録します（「現在時刻にする」で今の時刻が入ります）。同じプリンターで時間が重なると警告が出ます。
4. 登録した内容は「使用履歴」タブの表に出ます。使い終わったら、自分が登録した行の「結果を記録」で
   実際の使用量と完了・失敗を入れます。予定の取消もここからできます（カレンダーからも消えます）。
   これらのボタンは、登録した端末にだけ出ます。

使い終わってから記録だけ残す場合は「使い終わった（記録だけ）」を選びます。

## しくみ

```
ブラウザ（GitHub Pages の静的サイト）
   │  POST（JSON）
   ▼
Google Apps Script のウェブアプリ（カレンダーの持ち主の権限で動く）
   ├─ Google カレンダーに予定を作る・直す・消す
   └─ スプレッドシート「records」に記録を残す（記録の本体）
```

- 使用履歴に出すのは、使用者名・団体・連絡先・プリンター・日時・フィラメントの種類と色・使用量・備考です（だれでも見られます）。
- スプレッドシートの `filamentBrand`・`nozzle`・`fileName`・`purpose` の列は 0.1.0 の名残で、今は使いません（列をずらさないため残しています）。
- 予定の変更・取消には、登録したときに端末に保存した合言葉（トークン）が要ります。管理者はパスワードで取消できます。
- 管理パスワードは Apps Script のスクリプト プロパティに置き、ソースには書きません。10 回続けて間違えると 10 分間受け付けません。

## 受け口（Google Apps Script）の設定 — 管理者が最初に一度だけ

カレンダー（`4j9h5u08kqjfhe9faj31ui71i4@group.calendar.google.com`）に**予定を書き込める Google アカウント**で行います。

1. https://script.google.com/ で「新しいプロジェクト」を作り、名前を `KUEP-Logger` などにする
2. `コード.gs` の中身を全部消して、このリポジトリの [`gas/Code.gs`](gas/Code.gs) を貼り付けて保存
3. 歯車（プロジェクトの設定）
   - 「タイムゾーン」を `(GMT+09:00) 日本標準時` にする
   - 「スクリプト プロパティ」に `ADMIN_PASSWORD` を追加し、管理パスワードを入れる
   - （別のカレンダーを使うときだけ）`CALENDAR_ID` にカレンダー ID を入れる
   - `PRINTERS`（3DP の名前の一覧）と `HIDDEN`（管理者が選択肢から消したもの）は画面から操作すると自動で作られます。手で入れる必要はありません
4. エディタに戻り、関数 `setup` を選んで「実行」→ 権限の確認で許可する
   （「このアプリは Google で確認されていません」と出たら「詳細」→「（安全ではないページ）に移動」）。
   実行ログに出るスプレッドシート（マイドライブの「KUEP-Logger 使用記録」）が記録の置き場です
5. 「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」
   - 次のユーザーとして実行: **自分**
   - アクセスできるユーザー: **全員**
   → デプロイして「ウェブアプリの URL」（`https://script.google.com/macros/s/…/exec`）をコピー
6. [`site/js/config.js`](site/js/config.js) の `GAS_URL` にその URL を入れて main に push（数分でサイトに反映）

`Code.gs` を直したときは「デプロイを管理」→ 鉛筆 →「バージョン: 新バージョン」で更新すると、URL は変わりません。

## 設定

[`site/js/config.js`](site/js/config.js): 受け口の URL、カレンダーの URL、3DP の選択肢（`PRINTERS`）、フィラメントの種類、
材料費の目安（1 g あたりの円、利用分析の概算に使う）。

## 開発

サイトは HTML と JavaScript だけで、組み立ては要りません。検査は Python（[uv](https://docs.astral.sh/uv/)）と Playwright の Chromium で行います。

```sh
uv sync
uv run playwright install chromium
uv run pytest            # 文字認識の検査は CDN を読むのでネット接続が要る
uv run python -m http.server 8000   # → http://localhost:8000/site/
```

- `tests/test_gas.py` は `gas/Code.gs` を、Google のサービスの偽物（`tests/js/gas_mock.js`）と一緒にブラウザの中で動かして確かめます。
- `tests/test_app.py` は画面の通し（スクショの読み取り→登録（1280×720 でスクロールしないことも確認）→使用履歴の表→重なりの警告→結果の記録→取消→管理ページ）です。
- 版を上げるときは `CHANGELOG.md` の先頭・`pyproject.toml`・`site/js/config.js` の `VERSION` をそろえます（`tests/test_version.py`）。

main に push すると GitHub Actions が検査してから `site/` を GitHub Pages に置きます。

## ライセンス

MIT
