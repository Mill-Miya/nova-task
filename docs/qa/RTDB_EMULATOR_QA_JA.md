# N.O.V.A. Task RTDB Emulator P0-1 検証記録

- 実施日：2026年12月24日（日本時間）
- 対象：v0.6.1、基準コミット `97019c3346e2bbd7eb3a023f379a3de9c20c2537`
- 検証器：公式 Firebase Realtime Database Emulator 4.11.2、OpenJDK 21
- 結果：52/52合格（許可13件、拒否39件、失敗0件）。Rulesコンパイル・読み込みはHTTP 200。

## 実際に確認したこと

既に本人へ提示・適用報告を受けた非公開Rulesの本人識別子だけを、架空値に全9箇所置換したJSONをローカルEmulatorへ読み込んだ。置換後のJSON構造・条件は独立レビューで一致を確認した。本番データ、本番プロジェクト、実Googleアカウント、課金サービスには接続せず、ローカルの `127.0.0.1:19000` と `demo-nova-task` 名前空間のみを使用した。テストの認証状態はEmulator向け架空JWTのクレームを用いたもので、実際のGoogle認証ではない。

- 未認証、別UID、メール未確認、Google以外の認証プロバイダ、別ユーザーパス、ルート全体の読取拒否。
- 本人の正常タスク・カテゴリ作成と編集、access/schemaVersionのクライアント変更拒否、ロック状態の拒否。
- 不正revision、分数revision、長さ超過、不明フィールド、不正ID/status、古い更新時刻、スキーマ降格、物理削除、古い更新の再送、tombstone後の復活を拒否。
- PASS予約・正常受領記録の許可、予約上書き・不正証拠・受領記録再上書き・非本人読取を拒否。
- 正常な部分更新を許可、不正な子単独更新・必須項目削除・未知フィールドを拒否。禁止されたaccess変更を含む複数パス更新が拒否された後、対象タスクのタイトルとrevisionが変わっていないことを読戻して確認。

原記録は [RESULT.txt](rtdb-emulator/RESULT.txt)、実行したPython試験コードは [smoke.py](rtdb-emulator/smoke.py) に保存した。両ファイルは実行後に読み戻した正確なバイト列であり、個人情報・実認証情報・実タスク・本番Rulesは含まない。独立監査によりEmulatorの停止も確認済み。

## 再現手順（隔離したローカル開発環境のみ）

1. Java 21とPython 3が利用できる専用作業ディレクトリを用いる。実運用のFirebaseに接続しない。
2. 公式の[固定バージョンの配布マニフェスト](https://raw.githubusercontent.com/firebase/firebase-tools/v15.40.0/src/emulator/downloadableEmulatorInfo.json)に従い、[公式Emulator JAR](https://storage.googleapis.com/firebase-preview-drop/emulator/firebase-database-emulator-v4.11.2.jar)を取得し `rtdb.jar` として保存する。期待容量34,495,935バイト、公開SHA-256は `b70d99344caf17c98b6f910fa8f6edf32a7c016cb1035e8915f70d38901eb97f`。一致しなければ実行しない。
3. 承認済み非公開Rulesをローカルでコピーし、本人識別子の9箇所を `DEMO_OWNER_ONLY` のみに置換する。JSON構文と置換数を確認して `demo.rules.json` と命名する。原本・本番Rulesは変更しない。この個人向けRulesは公開リポジトリに含めない。
4. 同ディレクトリへ `smoke.py` を置き、`python3 smoke.py` を実行する。コード自身が空きポートを確認し、JARをループバック起動、ルールをロードし、架空のレコードのみ作成、試験後に終了する。実際のログイン用トークン・認証情報は不要。
5. 期待結果はRulesコンパイルHTTP 200と最終行 `52/52 rule cases passed`。再実行時も失敗や未実施を合格扱いしない。

参照：[Firebase Rules unit testing](https://firebase.google.com/docs/rules/unit-tests)、[公式CLIのDatabase Emulator起動・ルール読込実装](https://github.com/firebase/firebase-tools/blob/v15.40.0/src/emulator/databaseEmulator.ts)、[公式SDKのEmulator用mock token実装](https://raw.githubusercontent.com/firebase/firebase-js-sdk/main/packages/util/src/emulator.ts)。

## 残る正式受入条件

この結果は承認済みRulesの隔離実行についての証拠であり、本番への適用状態を確認した結果ではない。本番Rulesの実際の読み戻し・実Google認証、PC/iPhoneの認証済み同期と競合、通信量の実測、7日間の実用試験などは未確認。これらを完了するまでv1.0正式版の合格判定には移行しない。本試験では本番の設定・データ・アクセス権限を一切変更していない。
