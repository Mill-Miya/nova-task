# Widget QA — 手動集計連携 (2026-12-24)
対象: v0.6.1 / release 97019c3346e2bbd7eb3a023f379a3de9c20c2537。実タスク・本人認証・Firebaseへの接続なし。実機ScriptableではなくNode vm上のScriptable APIモック。

## 再現
- `node docs/qa/WIDGET_MANUAL_V001_QA.mjs js/widget-snapshot.js /path/to/NOVA-Task-Widget-Manual.js` （v001元の配布物の受信コードを用意。SHA-256検証必須）
- `node docs/qa/WIDGET_MANUAL_V002_QA.mjs /path/to/v002-candidate.js` （候補の正確なソースは docs/qa/widget/receiver-v002.candidate.js。SHA-256検証必須）
- v001は現行の公開側生成モジュールを実際にimportし、モック受信側へ渡す。v002は受信コードの候補の単体試験。v001配布物は含まれない。v002はQA専用の未配備候補コードのみ保存し、アプリの起動経路やキャッシュには組み込まない。
- app exporter SHA-256: 4e86339d8a90d4fa952c80158b2a52265a92670409044e0cf6e1b07a78f1a7e4
- v001 receiver SHA-256: 7863980367e14e2c82fbe78f1dcf5ff4837e307032c55fca571a70872941b36f
- v002 candidate SHA-256: 275dc7a46ed06a05db8b58d1eab562937f947a44a1c3bfb120055e70bc643bc7 (8,866 bytes)

## 結果
v001は12群PASS、4制約を実測。既存の生成器は集計件数4個と集計日時だけを出力。本文、タスクID、URL、UID、資格情報を含めない。未完了件数、進行中、今日、超過の４値、完了・アーカイブ等は除外。未送信の編集はローカル表示に反映。認証済みに限定した生成操作、Widget自体はネット接続なし。モックで手動確認・古いデータと不正入力の拒否・24h後の古い表示・明示的な消去を確認。ただし同時刻異内容と重複JSONキー、確認中の保存競合、部分書き込み破損後の復元に弱点。
v002未配備候補は17群PASS。重複キー（エスケープを使ったキーも含む）拒否、同時刻同内容は再保存不要、同時刻異内容の拒否、確認後／保存直前の再検査、UUID一時ファイルの読み戻し、検証済みの前データを別ファイルに保持、破損時の前データからの表示を確認。実際の別プロセス間での原子的な置換・CAS・ロックはScriptable API資料で保証されておらず未検証。受信候補を配備済みと扱わない。
既存アプリ側の独立parserもJSON.parse重複キーを許容するが生成器は正規形JSON、アプリ画面の取り込みには使用しない。今回のアプリ本体変更なし。全結果は同フォルダのRESULT参照。

## 方式比較
A. 手動共有＋Scriptableローカル保存: 既存方式。本人の明示操作と確認、集計値のみ、通信/追加サービスなし。最後の集計日時と古い状態を表示。推奨の現時点代替。
B. iOSショートカット: Share Sheetの入力を受けるショートカットからRun Scriptの明示的パラメータへ渡す構成は調査可能（現行はplainTexts/手動クリップボードでshortcutParameter未対応）。集計値だけを転送し、Safari/PWAやFirebaseの認証を自動取得しない。新受信フロー、実機試験が必要。iOS自動化が認証済みWebアプリから背景で任意データを取得できるとは主張しない。
C. 専用の読み取り限定認証: Webの認証永続性は同一オリジン境界を持つ。RESTのIDトークンは期限付き・現行本人権限は読み書き可能。専用クレーム／集計専用パス／データ規則など別設計と本人承認が必要。サービスアカウント、長期トークン、公開中継、追加課金は使わない。今回不採用。
ListWidget.refreshAfterDateは最短更新希望日時であり、OSの更新保証ではない。実際のiPhone/Scriptable/Shortcuts、ファイル置換の耐障害性、Firebase通信・無料枠は未計測。本件では追加費用0円、認証変更なし。

公式資料: [Scriptable args](https://scriptable.app/docs/reference/args/), [ListWidget](https://scriptable.app/docs/reference/listwidget/), [FileManager](https://scriptable.app/docs/reference/filemanager/), [UUID](https://scriptable.app/docs/reference/uuid/), [Apple Shortcuts入力](https://support.apple.com/guide/shortcuts/input-types-apd7644168e1/ios), [個人用オートメーション](https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/ios), [Firebase Auth persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence), [RTDB REST authentication](https://firebase.google.com/docs/database/rest/auth)。確認日2026-12-24 JST。
