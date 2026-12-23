# 実ブラウザ＋Firebase SDK＋IndexedDB 統合試験

2026-12-24 02:49 JST / v0.6.1 公開実装コミット `97019c3346e2bbd7eb3a023f379a3de9c20c2537`。実行対象は隔離された合成データ用ドライバであり、公開WebアプリのUIや実Firebaseを起動するものではない。

## 実行結果：3/3グループ合格

| 試験 | 実操作・合格条件 | 判定 |
| --- | --- | --- |
| 同一オリジンの実IndexedDB排他 | 同一Chromeコンテキストの2タブから同一ID・base revで同時保存。1操作だけpendingへ登録し、両タブのpendingが完全一致すること。別Chromeコンテキストには未共有であること | 合格 |
| 別コンテキスト間の実SDK差分同期 | 別々のChromeコンテキストをそれぞれ同一合成人物としてローカルRTDBへ接続。初期pendingを送信し、追加タスクの作成・他端末差分取得・正確なlastOp ack・pending解消を確認 | 合格 |
| オフライン保存・再開・競合・SDK再接続 | PlaywrightでコンテキストAをofflineにし、実navigator.onLine=falseを確認してSync停止。Aでは旧rev編集と独立した新規作成を保存。Bで同じ対象を更新し、Aは旧rev保持を確認。Aタブを終了・再生成して実IDBから両draftと旧revを取得後、Sync再始動。Bの最新版、Aの競合draft保持、独立pending送信・他端末反映を確認。追加で実SDK goOffline/goOnlineによりAを切断・再接続し、Bのtombstone、Aの実データ差分、本人確認ラッパー再確認カウンタを確認 | 合格 |

[実行ログ](rtdb-emulator/sdkqa/BROWSER_SDK_RESULT.txt) は公開時にもパス等の変更なし（実行時バイト単位一致）。コード3ファイルも実行時の内容そのもの。

Aの再生成後Sync集計はownerChecks 2、reconnects 1、conflicts 1、pendingTasks 1、観測431ms、Bは観測1398ms、pendingTasks 0。Aのpending 1件は意図的に保持した競合draftである。A/Bの観測区間は異なる。集計JSON受信推定2892/3703 bytesはFirebase請求量や無料枠利用量の実測ではなく、ネットワーク通信総量でもない。

## 環境および隔離

- Linux x86_64、Node 24.24.0、Playwright 1.62.1、Google Chrome for Testing **151.0.7922.34** の公式headless-shell（以前の [隔離UI/PWA QA](UI_BROWSER_QA_JA.md) と同一の配布物・実行ファイル）。
- Firebase SDK browser ESM：`@firebase/app@0.16.8`、`@firebase/database@1.1.8`。Firebase 13.5.1 のnpm依存マップと一致（先行 [SDK QA](RTDB_SDK_QA_JA.md) で確認済み）。
- Firebase公式 RTDB Emulator v4.11.2 / Java 21。承認済みRulesは本人識別子のみ架空の合成値へ置換し、実データ・実本人UID・実プロジェクト設定は使用しない。
- この追加試験ではfake-indexeddbを使用しない。ChromiumのネイティブIndexedDBと、実アプリのStore/Syncを使用。document/navigatorも実ブラウザのもの。実Authは使用禁止スタブ、本人確認は合成ユーザーと実SDK access/schema読取りを持つテストラッパー。
- Browser ESMをnpm固定版からHTML import mapで直接読み込む。バンドルやSDKのコード変更なし。ローカルHTTPサーバは許可リストにあるJSのみ配信し、RulesやEmulator JARをHTTP公開しない。127.0.0.1:19002 onlyの接続先、CSP接続制限、外部originのroute遮断、外部名前解決を行わないChrome設定、sandbox有効。新規Chromeコンテキスト、Service Worker無効（この追加試験はPWA更新検証ではない）。

### 実ファイル証跡

| ファイル | SHA-256 |
| --- | --- |
| `browser-driver.mjs` | `c094abacbd8be788e4f7df6b8a42e2b02ed5d9cab1e8a8cd2dc0c62f24cc35e9` |
| `browser-sdk-tests.cjs` | `98d5cfb205c27dfdf3fbfdab70c7f3a7501862b66917c7e5687a72f42cbe0e3f` |
| `run-browser-sdk.py` | `f6745f8f5cc3b4395196848151a150f95997934567d615c7e0b23216e4459ad6` |
| `BROWSER_SDK_RESULT.txt` | `323c30c77bbdfe84149991e6e3b06a4ad6e31edd04d4a3da2957015d0414f234` |

## 再現方法（テスト専用）

基本SDK QAの [再現手順](RTDB_SDK_QA_JA.md) で用意した隔離ルートの `rtdb-qa-demo/sdkqa/` へ本追加試験3コードを配置し、同じ原本モジュール照合、Node固定版・ローカル合成Rulesを使用する。Chrome実行ファイルはrunner内の相対パス通り、隔離ルートの別ディレクトリ `nova-task-browser-qa/chrome-headless-shell-linux64/chrome-headless-shell` に配置する。先行 [UI/PWA QA](UI_BROWSER_QA_JA.md) に記録したChrome for Testing公式配布ZIP（SHA-256 `3cfc2bd00d1bafcf8a68dc74c9c92bb7150ddc8d26ade948a776316e1cec4f14`）、展開実行ファイル（SHA-256 `e11fc9ce65c96313476f7ee9844b6fb6a9220fb048693cfe9eee00acf4170a9f`）を使用する。同じバージョン・ハッシュの配布物が既にある場合は再取得不要。Playwright 1.62.1 が利用可能なNode環境。依存はSDK QAのlockを維持し、Chromeダウンロードを伴う自動postinstallやsandbox解除は不要。

```sh
# 作業ディレクトリ rtdb-qa-demo/sdkqa/
NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost HTTPS_PROXY= HTTP_PROXY= ALL_PROXY= https_proxy= http_proxy= all_proxy= timeout 135 python3 run-browser-sdk.py
```

この指定はループバック限定試験のため。実本番やインターネットへのプロキシ設定変更ではない。再現不能・sandbox起動不能時は回避せず未検証として扱う。

## 残課題

実iPhone Safari/PWA、ユーザーの実Google認証、本番の個人タスク、PC/iPhone間同期、端末ストレージのOS再起動・ブラウザ強制終了後の耐久性、物理的な無線断、実無料枠・料金、7日間の実利用は未検証。今回の保持は同じChromeコンテキストでのページ終了・再生成であって、ブラウザプロセスごとの再起動や実iOSを保証しない。ブラウザofflineはPlaywrightによるネットワーク状態の模擬とSDKトランスポートの実停止・再開。実Authや本番remoteOwner全体の試験を意味しない。先行UI/PWAおよびPASS SDK試験と併せ正式運用前の隔離QAとする。
