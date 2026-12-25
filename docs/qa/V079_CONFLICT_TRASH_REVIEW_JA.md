# v0.7.9 競合中タスクの安全なゴミ箱移動

基準 v0.7.8、2026-12-25 JST。
- 確定競合の対象を開くと競合カードへ案内。「競合案を破棄してゴミ箱へ」は正本と競合の状態を照合できる場合のみ提示。本人の明示確認で、未反映案の解除と論理削除（復元可能）を一つのローカルIDBトランザクションで行う。通信後のCAS確定は既存同期に従い、他端末更新時は再度競合となり得る。
- PASSの場合、未反映が確定した conflict / resolutionAllowed と識別子一致を要求。元のPASS registry・履歴・出典は保持。未知、未確定、別の未解決PASS、古いrevision、認証/初回同期/接続/スキーマ不足で拒否。
- 本番Rules・データフォーマット・CAS・認証は不変。本番データへの操作なし。

実装試験29ケース合格、別担当の独立監査27ケース合格。Chromium 320/390/1365幅で通常競合タスクの選択案内・キャンセル・ゴミ箱移動・復元3/3。合成PASS用の隔離IndexedDBで失敗時一括中断・普通CASステージ・復元確認1/1。従来v0.7.7の47ケースおよびv0.7.8 UI2ケースも合格。iPhoneおよび本番Firebaseにおける実際の同期・権限検証は未実施。

再現方法（リポジトリルート、ローカル検証用ChromiumとPlaywrightを使用）:
```sh
node docs/qa/V079_CONFLICT_TRASH_UNIT_QA.mjs
node docs/qa/V079_CONFLICT_TRASH_UI_QA.cjs "$PWD" /path/to/chrome-headless-shell
```
