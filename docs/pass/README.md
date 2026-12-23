# N.O.V.A. PASS — タスク交換拡張 v1.1（候補）

N.O.V.A. Task用の手動コピーによる構造化データ交換資料です。既存のN.O.V.A. PASS v1.0の引継ぎ検索キーを置き換えるものではなく、互換性を保つ追加拡張の実装候補です。全AIでの採用・運用規程の改定・追加の認証や権限・外部サービスの自動起動は意味しません。

| 資料 | 用途 |
|---|---|
| [利用者向けクイックスタート](USER_QUICK_START_JA.md) | コピー・プレビュー・承認・旧PASSの扱い |
| [共通PASSタスク交換拡張の仕様](NOVA_PASS_PROTOCOL_v1.1_TASK_EXTENSION.md) | 形式・操作・版・競合・承認・互換性 |
| [JSON Schema](nova-pass-v1.1-task.schema.json) | Draft 2020-12の構造検証 |
| [AI向け生成指示](AI_PASS_GENERATION_GUIDE.md) | AIに新規/更新候補を作成させる手順 |
| [サンプルの説明](examples/README.md) | 正常例・異常例・旧キー例 |
| [NOVA-CAREER用の架空例](examples/valid/career-create.json) | 複数の検討タスク |
| [NOVA-ASTRO用の架空例](examples/valid/astro-create.json) | 再開・実作業の指示ではないアーカイブ確認候補 |
| [更新例](examples/valid/update.json) | 既存タスクのrevisionを照合する |
| [ネイティブ既存タスク更新例](examples/valid/native-update.json) | NOVA-TASKの既存UUID限定、未同期なら保留 |
| [エクスポート例](examples/valid/export.json) | 参照用であり、そのままインポートしない |
| [構造・静的検証記録](VERIFICATION.txt) | スキーマ合否と一部の実行時前処理を確認 |
| [エンジンとの照合](CROSS_VALIDATION.txt) | 純粋なインポートエンジンのfixture確認 |
| [リリース統合チェックリスト](RELEASE_INTEGRATION_CHECKLIST.md) | 配布・実機検証前の条件 |

## 使い方
1. 対応AIに仕様・生成指示を渡し、N.O.V.A. Task用のJSONを発行してもらう。既存PASS検索キーの場合はAIが原本を確認する。
2. 本人がJSON本文だけをコピーしてTaskへ貼り付ける。
3. アプリが端末内で解析し、変更候補を表示する。本人は必要な項目を選択して承認。
4. Taskは承認済み差分だけを本人認証下で保存・同期する。申請、応募、外部送信、他AIの起動、正式原本の更新は行わない。

本資料内のPASS識別子、企業例、タスク、期日、関連URLはすべて合成です。実際の通信、本人認証、FirebaseのSecurity Rules、複数端末や長期運用の検証とは区別してください。内部監査原本・本人UID・認証情報・個人データは公開資料に含めません。
