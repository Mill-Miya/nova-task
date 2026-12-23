# 実SDK・PASS競合と応答消失の追加試験

2026-12-24 02:45 JST / v0.6.1 実装コミット `97019c3346e2bbd7eb3a023f379a3de9c20c2537`。本番データ・認証・権限・アプリ本体を変更せず、ローカルFirebase RTDB Emulatorと合成データだけを使用。本試験は [実SDK基本8項目](RTDB_SDK_QA_JA.md) に2項目を追加した同条件の試験であり、基本8件との重複を除く純増は2項目。

## 実測結果

**10/10合格（再実行時）**。Node 24.24.0、Java 21、Firebase RTDB Emulator v4.11.2、Firebase SDK npm固定版（`@firebase/app@0.16.8`, `@firebase/database@1.1.8`）、fake-indexeddb 6.2.4。2つの論理端末と、本番v0.6.1の実Sync、Store、PASS ledger/transport/modelを使用。Google認証は模擬本人情報、access/schemaVersion確認は実SDKのローカル読取り。本番環境未接続。

| 項目 | 操作・合格条件 | 観測 |
| --- | --- | --- |
| 同一PASSの並行取込・選択部分差 | 端末Aは項目0だけ、Bは項目0・1を模擬承認し、独立Storeに確定後同時接続。項目0同一決定的task ID、A/B双方の対象ledgerがapplied、項目1はBのみで作成。サーバ記録はrev 1の一意な2件、対応する2件のreceipt読み戻し一致。同一PASSを再プレビューして対象全件eligible=false | 合格 |
| 実コミット後の応答消失と部分結果 | 2項目を模擬承認。実SDKトランザクションで項目0のタスク書込み成功後、テスト専用ラッパーが応答を意図的に例外へ変換。項目0=unknown、項目1=queued、項目0のreceiptなし・項目1のタスクなしを他端末から確認。その後SDK goOfflineからSyncを再始動。2項目applied、項目0のlastOp/revを保持、項目1もrev1、両receipt読み戻しを検証 | 合格 |
| 基本8項目の再試験 | 初回、差分、保存、競合、category、SDK接続断/復帰、access取消等 | 8/8合格（既存記録と同範囲） |

PASS receiptの実書込み/読戻しは新規試験、receipt上書き拒否は先行[Rules試験](RTDB_EMULATOR_QA_JA.md)で別途確認済み。今回の記録はネットワークや無線を抜く物理試験ではない。項目0は実コミット後の応答消失をプログラム内で注入し、アプリの永続ledger動作と実Sync再接続処理を確認した。実際の通信切断はSDK goOffline/goOnlineでローカルWebSocketに対して実行した。本人承認はテスト内合成値のみ、実本人操作やGoogle認証は未実施。

単一基本タスクの同一ループバックでの更新反映は98ms。A/B観測時間2643/2642ms、Sync計測対象transaction 9/10回、推定受信JSON量16207/13597 bytes。応答消失注入用の独立WorkerトランザクションはSync本体メトリクス外であり、通信量・総トランザクション数の完全集計ではない。実インターネット伝送、端末UI、通信課金、Spark利用枠の実測を意味しない。

## 初回失敗の記録と再実行

初回実行はRulesコンパイルHTTP200後にNode SDKのローカルWebSocket接続待ちがタイムアウトし、テスト本体未到達。プロキシ環境変数をローカル試験限定で無効にし、loopbackをNO_PROXYに指定した同じハーネスで再実行し10/10合格した。セキュリティ規則・期待条件を緩和していない。本番通信へのプロキシ設定変更もしていない。初回失敗を削除せず `SDK_PASS_FIRST_ATTEMPT.txt` に残した。結果2ファイルはNode/Pythonの内部ディレクトリ名だけを公開時にプレースホルダへ置換し、失敗理由・各判定・計測値は実出力のまま。

## 再現

基本SDK試験の固定依存・合成Rules・エミュレータJAR・8モジュールの作成方法を [基本8項目の記録](RTDB_SDK_QA_JA.md) に従って準備し、同じ `sdkqa/` に本追加スクリプト2本を配置して以下。必ず127.0.0.1:19001 の isolated demo namespaceのみで実施すること。

```sh
NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost HTTPS_PROXY= HTTP_PROXY= ALL_PROXY= https_proxy= http_proxy= all_proxy= timeout 135 python3 run-sdk-pass.py
```

- `sdk-pass-tests.mjs` と `run-sdk-pass.py`：実行した内容そのもの。従来の8項目ハーネスは変更なし。
- 実行コードSHA-256：`0ec7b4b529396f2b1a6b629f7f78d26e1d226ea098022381752c9f6347a3846f`
- runner SHA-256：`1f91a327b351352eb46ed542d1471d2973d10e18ac9987128c0c6d917ea525ea`

## 残課題

実本人認証・実端末の独立ストレージ、ブラウザIndexedDB、Safari/PWA、物理的通信断とOS終了時の保存、7日実用、実料金枠内運用、実機UIの全受入条件は未確認。既存カンバン・本番データ・Rulesを触らず、引き続き正式運用前の検証として扱う。
