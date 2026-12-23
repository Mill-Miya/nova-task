# N.O.V.A. Task RTDB差分取得・REST SSE検証（P0-3）

- 実施日：2026年12月24日（日本時間）
- 対象：v0.6.1（アプリ基準コミット `97019c3346e2bbd7eb3a023f379a3de9c20c2537`）
- 環境：公式 Firebase Realtime Database Emulator 4.11.2 / OpenJDK 21 / Python 3、ループバック専用
- 結果：必須8/8、追加REST SSE 2/2合格（未確認0、失敗0）。Rules読み込み・コンパイル成功。先行52件Rules試験と13件CAS試験とは別の10項目。

## 対象と実測結果

アプリの差分取得は `updatedAt` を順序キーとし、保存カーソルから60秒戻した境界（0未満は0）で `startAt` を実行する。これと同じパラメータによるRESTフィルタを試験し、JSONの順序そのものではなく、取得されたレコード集合・revision・更新証跡を比較した。

| 試験 | 実際の観測結果 |
| --- | --- |
| 60秒戻した境界の同時刻タスク | 同時刻2件を取得、1ms古い前方レコードを除外、歴史的tombstoneも取得 |
| 元のカーソルに同時刻タスク | 同時刻の2件を両方取得 |
| 60秒重複範囲 | 元のカーソル以前の範囲内3件を回復、範囲外は除外 |
| カテゴリのインデックス | タスクと同じ境界条件 |
| 現時刻前後1.5秒の本人更新 | 適用・読戻し成功 |
| 現時刻前後120秒の本人更新 | 拒否、対象レコードなし |
| 7件の異なるレコードを並行更新／作成 | 全7件HTTP 200、serverTimestampが整数に解決、lastOp一致 |
| 重複範囲での新規取得 | 期待レコード全集合、revision、tombstone一致 |
| REST SSE初期状態と変更イベント | 初期データ一致、更新後のrevision・lastOpをイベントから確認 |
| REST SSE切断後に再接続 | 切断中に確定したtombstoneを初期スナップショットから確認 |

## 試験方法と制約

先行試験と同じ承認済み非公開Rulesの本人識別子9箇所だけを架空値に置換し、ローカルEmulatorにロードした。古い境界時刻のテスト用レコードはローカルの管理者権限で投入した合成初期状態であり、過去時刻の本人書込みが許可されたことを意味しない。現在に近い時刻、極端な過去・未来、serverTimestampによる並行書込みは架空本人の認証クレームでRulesを実際に評価した。

REST SSEは `Accept: text/event-stream` を付け、イベントからローカルのテスト用JavaScript非依存キャッシュにデータを反映する試験（Python）を実行した。SSEを明示的に閉じ、確定更新後に再接続して最新状態を読んだ結果である。実アプリのFirebase SDKのonChildAdded/onChildChanged処理、端末キャッシュの再接続や保存カーソルの進行、PC/iPhone間同期・ネットワーク障害復旧を検証した結果ではない。また、60秒より古い読み取り境界外のレコードをこのクエリで取得できないことも確認したものであり、任意の長期欠損を全件修復する仕組みの証明ではない。

本番への接続・本番Rulesの読戻し・実認証情報の利用・本番データ変更・権限変更は行っていない。

## 再現手順

[RTDB Emulator検証記録](RTDB_EMULATOR_QA_JA.md)と同じ公式JAR、架空本人識別子に置換したローカル専用Rulesを用意する。[query.py](rtdb-emulator/query.py)を保存し、同ディレクトリで `python3 query.py` を実行する。初期データと変更は全て架空で、接続先はループバックに限定。終了処理でEmulatorを停止する。

- 生の実行記録：[QUERY_RESULT.txt](rtdb-emulator/QUERY_RESULT.txt)
- 期待結果：必須8/8合格かつ追加SSE 2/2合格、未確認0。
- 正確な実行後ファイルを保存し、独立監査で私的識別子等の混入がないこと、Emulator停止を確認済み。

参考：[Firebase Realtime Database REST — Retrieve Data / Filtering / SSE](https://firebase.google.com/docs/database/rest/retrieve-data)、[REST API Reference](https://firebase.google.com/docs/reference/rest/database)。

正式版の受入には実機・本番設定・通信量・7日実用試験などが残る。
