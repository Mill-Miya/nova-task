# 実SDK・Chromium native IDB バッチ処理候補の比較実験（未採用）

2026-12-24 03:01 JST。基準実装v0.6.1公開コミット `97019c3346e2bbd7eb3a023f379a3de9c20c2537`。**候補は実験用で、本番app・Rules・認証・DBには適用していない。** 維持すべきデータ整合性を確認するため、既存同期のイベント毎保存に対し、同じコレクションのイベントを最大128件にまとめる案を隔離試験した。

## 比較実測：2/2グループ合格

ローカルの同一RTDB Emulatorに、ベースライン実装と候補実装を別々のChromeコンテキスト・別々のネイティブIndexedDBで同時接続。3番目のローカルSDK書込み側が100件のタスク変化とカテゴリ1件の変化を送信。全対象の更新・カテゴリrevisions、最終records/categoryRecords、両cursor、pendingを照合した。

| 保持タスク数 | baseline 観測時間 | 候補 観測時間 | Store.mutate baseline→候補 | changed callback baseline→候補 | deltaEvents 両者 | 受信JSON量推定 両者 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 614 ms | 311 ms | 101→2回 | 101→2回 | 101 | 38,360 bytes |
| 1,000 | 1,140 ms | 599 ms | 101→2回 | 101→2回 | 101 | 38,360 bytes |

どちらの保持件数でも最終状態がdeep-equal、pendingなし、cursor一致。ローカル観測時間は今回の単回実測で約49%／47%短縮、保存呼出し・状態変更通知回数は101から2へ削減された。delta件数、推定受信JSON量は不変であり、Firebase通信量削減の証拠ではない。

計測は両コンテキストが同じ書込みを同時受信する条件。Nodeから約100ms間隔で状態を確認したサンプル観測時間であり、CPU/IDBの同時実行競合、取得のタイミング、測定ジッターを含む。複数回の統計値ではない。本番PC/iPhoneの処理時間、保証値、ネットワーク転送全量、Firebase請求量・無料枠の実測ではない。

## 正常系・競合回帰

- 実Chrome＋ブラウザSDK＋ネイティブIndexedDBの[既存3項目](RTDB_BROWSER_SDK_QA_JA.md)を候補にだけ差し替えて3/3合格。同一オリジン排他、独立コンテキストの差分同期、offline/ページ再開/SDK再接続。基準試験と同範囲で新規受入件数として二重集計しない。
- Node SDK＋fake-indexeddbの[既存PASS込み10項目](RTDB_SDK_PASS_QA_JA.md)を候補にだけ差し替えて10/10合格。同時更新、pending、PASS競合と応答未確認の復旧。実Google認証や実ディスクではない。同範囲の再回帰であり新規受入件数としては扱わない。
- 100／1,000件のburst比較のみが今回追加した正常データの実測2グループ。タスク＋カテゴリの同時更新を含み、最終一致を確認。回帰記録の合否・性能指標は本番採用の承認を意味しない。

## 候補の仕組み・未採用理由

生成した候補は、コレクションごとのイベントを上限128件の配列にまとめ、同一保存トランザクション内で元の順序でmerge。最初のonValue callbackがenqueueされる前、およびqueue処理開始時にgroupを分離して初回取得と後続deltaの境界を維持。世代/接続の生存確認、cursor、既存CAS、pending ack、PASS transport、Security Rulesは変更しない。初回取得前の子イベントが無処理のときにchanged通知を抑制する。

ただし異なるコレクション間の中間イベント／描画時点の順序は変わり得る。最終同値は今回の正常データで確認したが、すべての中間状態や利用者操作が同じとは限らない。また管理側から規則外の破損カテゴリが入った場合、groupのトランザクション全体がabortし、先行正常レコードも同じgroup内では保存されない可能性がある（従来の個別保存では先行レコードが保存済みになり得る）。cursorが永続化されないため再取得可能な設計ではあるが、同一破損入力で繰り返し停止しないことや診断値の失敗時集計は未検証。規則外破損データのgroup単位rollbackはコード確認に基づく仮説・リスクであり、今回の正常データ試験では再現していない。以上の理由により**性能結果だけで候補を本番に適用しない**。異常系・可視性・遅延したイベント・直接競合・実機上の負荷を追加審査する。既存のv0.6.1本番は変更なし。

## 出典・実験環境・コード再現

Linux x86_64、Node24.24.0、Java21、公式RTDB Emulator4.11.2、Playwright1.62.1、Chrome for Testing151.0.7922.34、Firebase13.5.1の公開npm依存マップに対応するapp0.16.8/database1.1.8。ブラウザはネイティブIndexedDB、Node回帰はfake-indexeddb6.2.4。先行[SDK QA](RTDB_SDK_QA_JA.md)／[ブラウザSDK QA](RTDB_BROWSER_SDK_QA_JA.md)と同じ架空所有者・ローカルRules・既存依存。ループバック19002のみ、CSP／HTTP配信許可リスト／sandbox有効／外部名前解決制限。Google実Auth・実データ・本番サーバ接続なし。

実行候補（公開実装のCDN importsを含む実験原本）SHA-256: `a053ae50bc8ad0ed28a0208718468df9c9514cbdebebccdfbe595df740249746`（16,225 bytes）。既存SDK QAのNode/import map用import差替え済み候補SHA-256: `afcc4d42c8a74ae2800d665d1ce00b8678f33c3b3c88fffe391f97f01c80b1c4`。候補の2ファイルを再生成する4置換は、独立読み取り確認で実験時ファイルとバイト一致。再現用補助スクリプト `prepare-batch-candidate.py` は同じ置換を収録し、出力SHAも確認する。補助スクリプトそのものは未実行（同じ置換式のインメモリ適用は独立に実施済み）。生成する候補を公開アプリのjs/以下へ配備しない。

先行3試験と同じ隔離構成の `rtdb-qa-demo/sdkqa/` に本資料の試験用コード／生成スクリプトを置き、既存の基準コード・`prepare-source.py` で準備した輸入差替え用firebase.js・固定依存・Chrome／Emulatorを使用。ループバックのみに限定した環境で、1件ずつ実行する。実行しているエミュレータの重複を避ける。

```sh
python3 prepare-batch-candidate.py /path/to/local/nova-task
# 各コマンドの前に同じ NO_PROXY 等を設定（ローカル試験限定）
NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost HTTPS_PROXY= HTTP_PROXY= ALL_PROXY= https_proxy= http_proxy= all_proxy= timeout 135 python3 run-browser-sdk-batch.py
NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost HTTPS_PROXY= HTTP_PROXY= ALL_PROXY= https_proxy= http_proxy= all_proxy= timeout 135 python3 run-sdk-pass-batch.py
NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost HTTPS_PROXY= HTTP_PROXY= ALL_PROXY= https_proxy= http_proxy= all_proxy= timeout 135 python3 run-browser-burst.py
```

原記録と試験コードは `rtdb-emulator/sdkqa/` 内の本資料追加ファイル。Browserログ2点は実出力そのまま、Node PASSログのみNode警告にあった環境パスを公開用プレースホルダに置換し、ケース判定／数値は変更なし。Appのv1.0受入を正式合格としない。
