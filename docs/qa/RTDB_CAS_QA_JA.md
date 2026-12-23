# N.O.V.A. Task RTDB CAS・競合追加検証（P0-2/P0-3/P1-1）

- 実施日：2026年12月24日（日本時間）
- 対象：v0.6.1（アプリ基準コミット `97019c3346e2bbd7eb3a023f379a3de9c20c2537`）
- 環境：公式 Firebase Realtime Database Emulator 4.11.2 / OpenJDK 21 / Python 3、ループバック専用
- 結果：13/13合格、失敗0件。Rulesのコンパイル・読み込み成功（HTTP 200）。先行の隔離Rules試験52件とは別の追加13項目を実行した。

## 実測結果

| 試験 | 観測結果 |
| --- | --- |
| 2クライアントの同一revision・ETag取得 | 一致 |
| 同じETag・revisionからの並行CAS | HTTP 200と412、書込み成功は1件 |
| 勝者の読み戻し | title・revision・lastOpが勝者の内容と一致 |
| Rules上は適正な次revision、ただし古いETag | HTTP 412、元の状態を保持 |
| serverTimestamp | 整数に解決、更新前後の差208ms、非減少 |
| 最新ETagによる明示的な再試行 | HTTP 200、revisionとlastOp更新 |
| tombstoneへのCAS更新 | HTTP 200 |
| tombstone後の遅延更新 | HTTP 412、元の状態保持 |
| 最新ETagによるtombstone復活 | HTTP 401、元の状態保持 |
| 同じNULL ETagへの異なるPASS予約 | HTTP 412と200、勝者1件 |
| 最新ETagによる既存PASS予約の上書き | HTTP 401、勝者の値保持 |
| タスク書込み応答を捨て、読み戻して照合 | task revision・lastOp・passSource一致 |
| 受領記録の応答を捨て、読み戻し・重複再送 | 最初の受領記録と一致、再送HTTP 412・401、記録不変 |

## 方法と制約

先行の[52件のRules試験](RTDB_EMULATOR_QA_JA.md)と同じ承認済みRulesから本人識別子9箇所のみ架空値に置換したルールを、隔離Emulatorに読み込んだ。実データ・実UID・本番プロジェクト・実Googleアカウントには一切接続していない。同一架空本人の認証クレームを利用し、二つの独立HTTPリクエストをスレッドのbarrierで並行送信した。取得時に `X-Firebase-ETag: true`、条件付きPUTでは `if-match` を使用した。

タスク・受領記録の「応答消失」は、アプリ側で成功応答を意図的に利用せず読み戻す条件を模擬したもので、実際に通信を遮断したわけではない。タスク削除後の遅延編集はtombstone確定後に古いETagで送信した。208msはローカルEmulatorでの更新時刻差であり、端末間同期速度または本番通信遅延の測定ではない。

この結果はREST APIのCAS・Rules評価を実際にEmulatorで検証した証拠。アプリ本体のJavaScript SDK、ブラウザ端末キャッシュ、オフライン回復、実Google認証、実本番Rules、PC・iPhone間の同期と競合、7日間実用試験の合格を意味しない。本番設定・データ・アクセス権限には変更なし。

## 再現手順・証跡

先行の[RTDB Emulator検証記録](RTDB_EMULATOR_QA_JA.md)に沿って、専用ディレクトリ内に公式JAR（SHA-256検証済み）、架空本人に置換した `demo.rules.json` を準備し、[cas.py](rtdb-emulator/cas.py) を実行する。コードはポートの空き確認、ループバック起動、ルール読み込ませ、架空データの試験、終了処理までを行う。期待最終行は `13/13 targeted CAS cases passed`。失敗や環境制約による未実施を合格扱いしない。

実行した正確な試験コード・[CAS_RESULT.txt](rtdb-emulator/CAS_RESULT.txt)を保存済み。両ファイルに実UID・個人タスク・認証情報・本番Rulesは含まない。独立レビューによりEmulator停止を確認した。

公式参考資料：[Firebase REST Conditional Requests](https://firebase.google.com/docs/database/rest/save-data)、[REST API reference — conditional requests](https://firebase.google.com/docs/reference/rest/database)。
