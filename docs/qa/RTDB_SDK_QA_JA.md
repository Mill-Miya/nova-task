# 実Firebase SDK・Sync/Store統合試験（隔離環境）

2026-12-24 02:40 JST / v0.6.1 実装コミット `97019c3346e2bbd7eb3a023f379a3de9c20c2537`。試験用のコード・資料のみ。本番アプリ・認証・権限・データ・既存Rulesへの変更なし。

## 結果（実行済み）
**8/8項目合格。** Firebase公式 RTDB Emulator v4.11.2、Java 21、Node 24.24.0、`@firebase/app@0.16.8`、`@firebase/database@1.1.8`（npmの firebase@13.5.1 公開依存マップと一致）、fake-indexeddb@6.2.4。アプリのSync/Store/model/category/PASS関連8モジュールを対象コミットから取得しGit blob SHA照合。ローカル専用Firebase SDK WebSocketが実際に接続。Rulesは先行52件試験と同じ、本人識別子のみ合成値へ置換した承認原本。別々のFirebase appと別々のfake-IDB Storeキーを持つ論理端末A/Bを同一合成所有者として接続。

| 項目 | 判定 |
| --- | --- |
| 初回SDKコールバック、同一timestampの2記録、task/category cursor・初回子イベントの二重集計回避 | 合格 |
| 実Syncトランザクション、pending ack、Bの変更をAに差分反映 | 合格（このループバック実測92ms） |
| オフラインpending保存、同一プロセスのStore閉じ直しで保持 | 合格（fake-indexeddb） |
| 再開により停止中の別端末変更を取り込み、旧draftは競合として保持、別pending新規作成を送信 | 合格 |
| 同じbase revisionを持つ2論理端末の競合、サーバrev=2に一方のみ成功し他方のdraftを競合保存 | 合格 |
| categoryの独立cursor、送信、他端末差分、ack | 合格 |
| SDK goOffline/goOnline実WebSocket切断・再接続、tombstone取得、模擬本人ゲート再確認、復活拒否 | 合格 |
| emulator access取消を模擬、Sync停止・本人マーカ削除・未送信draft保持 | 合格 |

直接Firebase DB SDK＋エミュレータを使った試験であり、CAS REST試験やSDKモックのみの試験とは異なる。Google認証そのものは実行しない。CDNインポート3箇所をNodeの同等固定版・認証使用禁止スタブに置換しただけで、Sync本体、Store、各モデルは変更なし。remoteOwnerは合成本人オブジェクトとSDK経由の実ローカルaccess/schema読取り付き模擬ラッパーであり、本番のGoogle認証・connectFirebaseや本番remoteOwner全体を検証したとの意味ではない。Node fake-indexeddbの記憶は同一プロセスのみであり実端末ディスク再起動を保証しない。

`SDK_RESULT.txt` は実際の試験出力。公開に当たりNodeの環境パスだけを `<isolated-test-directory>` に置換し、ケース結果・時刻差・集計値の編集なし。最終集計のA/B観測中は約1063ms、A/B各transaction 3/5件、集計JSON受信量推定6871/7818 bytes。92msは単一のローカル試験で一般的な同期時間、保証値、Firebase請求・Spark利用枠の実測ではない。意図的なオフライン・権限取消のためAのpending保持を確認しており、未送信0件を主張しない。

## 再現手順
専用の空のローカルテストディレクトリを用意する。先行 `../RTDB_EMULATOR_QA_JA.md` の規則・JAR再現手順で親ディレクトリに `smoke.py`、`rtdb.jar`、私的に作成した合成Rules `demo.rules.json` を置き、その下の新規 `sdkqa/` に本資料の5ファイル（`sdk-tests.mjs`, `run-sdk.py`, `package.json`, `package-lock.json`, `prepare-source.py`）を置く。Rulesは公開しない。本番UIDや本番URLを使わない。

アプリのローカルGit checkoutに対象コミットが存在することを確認し、SDKQA用空ディレクトリで次を実行する。

```sh
python3 prepare-source.py /path/to/local/nova-task
npm ci --ignore-scripts --no-audit --no-fund
# npm ci は公式 npm レジストリの公開パッケージ取得のみ。
# localhost の emulator 接続。本番プロジェクトには接続しない。
NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost HTTPS_PROXY= HTTP_PROXY= ALL_PROXY= https_proxy= http_proxy= all_proxy= timeout 135 python3 run-sdk.py
```

`prepare-source.py` は再現用に作成した補助コード（今回の実行では同等のソース取得・照合・インポート置換を実施済みだが、この補助コードそのものは未実行）。依存関係は実際に実行したpackage-lockで固定。runnerは先行smoke.pyのisolated setup部分とfinally cleanupを再利用し、127.0.0.1:19001、demo-nova-task namespaceのみ。試験コードとrunnerそのものは実行時の内容を保存。SDK QAには実アカウント/実資格情報/実プロジェクト設定を絶対に使わないこと。

## 残課題
本番適用Rulesの実際の内容、実Google認証、認証済みPC/iPhone同時実機、Safari/PWAの実ディスク保存・アプリ終了復帰、物理端末の通信断、PASS ledger/transport のSDK統合、実利用枠と7日間実用試験は別途必要。8/8試験はv1.0正式条件を単独で満たすものではない。
