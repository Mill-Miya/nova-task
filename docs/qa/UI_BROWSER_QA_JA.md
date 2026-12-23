# N.O.V.A. Task ブラウザ実動作・PWA隔離QA（v0.6.1）

実施: 2026-12-24 02:44 JST  
基準: v0.6.1 公開コミット `97019c3346e2bbd7eb3a023f379a3de9c20c2537`。同一ソースの後続文書コミットは可。

## 判定: 隔離Chrome試験5/5グループ合格

| 試験 | 実観測 |
|---|---|
| 1365×768 | デスクトップ5列カンバン、画面横方向のはみ出しなし、長いラベル、追加・編集・Escape、元のカードへフォーカス復元を確認。 |
| 390×844 | スマートフォン相当の画面幅、下部ナビ、その他メニュー／Escapeとフォーカス、1列切替、追加・編集・状態移動、長タイトル、画面横方向のはみ出しなし。 |
| 320×720 | 上記の狭幅での同一条件に合格。390/320では編集時に高さ420pxに変更し、ダイアログが表示範囲内に収まることも確認した。 |
| Chrome実ブラウザのオフライン | Service Workerの制御を確認後、ネットワークを切断。キャッシュ外fetchが実際に失敗することを明示確認し、オフライン再読込・架空タスクの保存・再読込後のIndexedDBデータ保持に成功。 |
| Chrome実ブラウザのPWA更新 | localhostで検証専用CSSコメント追加版と対応するService Workerを用意。不整合時は新workerがredundant、旧cacheを維持。整合版は待機状態になり旧画面では旧CSSを維持。旧画面終了後に新版が有効化、22資産cacheと架空タスクの保持を確認。 |

生の実行結果: [UI_BROWSER_RESULT.txt](UI_BROWSER_RESULT.txt)。試験コード: [UI_BROWSER_QA.cjs](UI_BROWSER_QA.cjs)。いずれも公開アプリの実行コードではなく再現用試験成果物。

## 隔離・実測環境

- Linux x86_64、Node 24.24.0、Playwright 1.62.1、Google Chrome for Testing **151.0.7922.34**（公式headless-shell）。
- 公式配布ZIPの実サイズ **120,231,126 bytes**、Google配信ヘッダのMD5 Base64 `eSBHs8JiXX1LD8fE/GfXrQ==` と実ファイル一致。ZIP SHA-256 `3cfc2bd00d1bafcf8a68dc74c9c92bb7150ddc8d26ade948a776316e1cec4f14`、展開済み実行ファイルSHA-256 `e11fc9ce65c96313476f7ee9844b6fb6a9220fb048693cfe9eee00acf4170a9f`。後者はZIP内実行ファイルともバイト一致。
- 読取確認した試験ソースSHA-256 `fe8925aebe85bad93a6b54a4ca8dff340d3f6e9c60fba67501f3052ce21a6c2d`、実行結果SHA-256 `910493e61467a16f6757d9df477c79450d9b993500afbd286881f5881ebe6dd3`。
- Service Worker本体SHA-256 `e5c68b2875c683e1b9e0f3a40607bcb9e542c1062f599f20a99361292c749032`、公開Git blob SHA-1 `82f187dc4352161b9b8a7cc31b38ccf930c6cc0b`。試験対象22シェル資産すべてService Worker記録SHA-256と再照合同一。index/style/app.jsも公開Git blobと一致。
- 試験コードはローカル専用HTTPを127.0.0.1の一時ポートに公開、/nova-task/の許可資産のみ返す。外部originのPlaywrightルートはabort、Chromeの名前解決規則はlocalhost/127.0.0.1以外を解決しない設定。sandboxは明示的に有効（chromiumSandbox:true、--no-sandbox不使用）。試験コンテキストは新規作成し、架空データを使うデモのみを操作。実Googleログイン、実タスク、本番Firebase接続・権限変更・実データ操作は行っていない。通信パケット捕捉を実施したわけではない。
- 合格記録は実行担当による5/5結果をもとに、別担当が上記実行コード・結果・ZIP/実行ファイルチェックサム・22資産と公開Git blobの一致を読み取りで再確認した。ブラウザ実行の独立再実行までは行っていない。

## 再実行方法（テスト専用）

Chrome公式資料: [Headless Chrome shell](https://developer.chrome.com/docs/automation-and-testing/headless-chrome-shell)、[Chrome for Testing配布一覧](https://googlechromelabs.github.io/chrome-for-testing/)。

Playwright 1.62.1が利用可能なNode環境で、対象コミットの正確なシェル資産22件+sw.jsを持つ公開ソースのローカルコピーを用意する。対応するヘッドレスブラウザが既にある場合は再ダウンロード不要。今回の公式Linux版の例（任意の隔離作業ディレクトリにのみ展開し、追加契約・グローバルインストール不要）:

```sh
curl -fL --max-time 180 --max-filesize 150000000 \
  -o shell.zip \
  https://storage.googleapis.com/chrome-for-testing-public/151.0.7922.34/linux64/chrome-headless-shell-linux64.zip
wc -c shell.zip  # 120231126
openssl dgst -md5 -binary shell.zip | openssl base64 -A
# eSBHs8JiXX1LD8fE/GfXrQ==
unzip -q shell.zip -d browser-qa
node docs/qa/UI_BROWSER_QA.cjs <公開ソースのローカルルート> <chrome-headless-shellのパス>
```

入力ソースの22シェルハッシュが一致しない場合は起動試験を中止。sandbox付き起動不能、配布制限、サイズ上限超過の場合は無理に回避しない。試験内で使用するCSSコメント変更とService Workerハッシュ変更は、localhostサーバ内に限定した合成更新であり本番GitHub Pagesの変更ではない。

## v1.0に向けた未確認事項

- 390/320幅はChromeのモバイル相当エミュレーション。iPhone Safari・ホーム画面PWA・実ソフトウェアキーボード・実タッチ動作の保証ではない。高さ420pxへの変更は人工的なviewport変更。
- ブラウザオフライン中の永続データは**本人データではなく、端末内デモで新規作成した架空タスク**。認証済みFirebase同期、未送信クラウド操作、PC/iPhone間の競合・再接続、実際の通信量・無料枠は別途確認する。
- 本QAで本番Webアプリ、既存データ、認証、Firebase規則、公開範囲を変更していない。7日間の実運用試験とその他受入条件を未完了のまま維持する。今回の実行結果だけでv1.0完了としない。
