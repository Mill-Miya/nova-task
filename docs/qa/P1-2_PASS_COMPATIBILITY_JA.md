# P1-2 共通PASS互換性・受入証跡（v1.0候補用）

基準: v0.6.0 GitHub commit b1dfbc1c9094dbd769b0e483ed7b9392216ab29a の js/pass.js を公式連携で読み取り、ローカル検証対象のGit blob SHA-1 9a7c71bd2566d2bd6eaa37c6524fc96bf2488860 と一致確認。エンジンSHA-256: 74ca9987a09f0899e56352792a220bc76f54de8707cf79acb18c018ee2586c15。配信中の版やFirebase設定までの同一性は本調査の範囲外。

## 規格の互換性
- 従来の v1.0 PASS: 12桁大文字16進識別子の検索キー。正本は既存Driveの引継ぎ記録。対応AIが公式接続で完全一致、権限、期限、担当、最新版、競合を確認する。TaskアプリはDriveへ接続せず、裸キーのみは取り込めない。
- v1.1 Taskインライン拡張: 同形状IDを含む自己完結したJSON、protocol/version/transport/passId/issuer/recipient/issuedAt/dataType/operation/payload。追加拡張候補であり既存v1.0正本、他AI、共通運用規程の正式更新を意味しない。IDは秘密・認証・権限ではない。
- JSONは型、サイズ、許容操作、出所/ID、版、input controls、URLを端末内で検証。人の承認前は解析のみ。承認対象だけを差分保存・送信待ちにし、実適用を区別する。
- 出力先は人の手動貼付先。AIへの自動送信、AI起動、応募、研究開始、Drive原本変更、既存正本への実行指示を意味しない。未知版/operationは拒否。NOVA-TASKの既存native UUIDは新規化禁止。
- 資料: 公開済み候補の docs/pass/README.md、NOVA_PASS_PROTOCOL_v1.1_TASK_EXTENSION.md、AI_PASS_GENERATION_GUIDE.md、USER_QUICK_START_JA.md、JSON Schema、架空例。従来のPASS_PROTOCOL_v1.0、WORKSPACE_INDEX_v1.7、CAREER_OPERATION_SPEC_v1.1、NCC_ACTIVITY_OPERATING_PROTOCOL_v1.0は以前の公式読取調査で確認済み。原本の非公開ID、URL、本文は本報告に含めない。今回は再読・改定・保存を行っていない。

## Career形式の合成マッピング
既存NOVA-CAREER運用設計の機会ID、対象、締切JST、出典、検証状態の概念だけを用い、2件の新規架空データを作成。実際の募集、台帳、本人情報は取得・転記しない。
| 入力概念 | Task PASS |
|---|---|
| 機会IDと確認アクション | source=NOVA-CAREER / externalId=[機会ID]:review |
| 合成レコード版 | sourceVersion（実データに版がなければ勝手に推測しない） |
| 名称 | task.title、本人が判断する確認タスク |
| 確認状況/対象 | task.notes。未確認をそのまま表示 |
| 締切 | JSTのdue/dueTimeへ分離。不明は空欄 |
| 出典 | task.relatedUrls。自動アクセスしない |
| 作業区分 | task.category=就職活動。元の募集・正式状態と別 |
| AI発行者 | issuer。sourceをAI名に変更しない |

合成ケースの生JSONは別途検証用成果物に保持。fixtureは2030年の架空日程・固定試験IDで実機登録用ではない。
実測: 運用版とGit blob一致した純粋エンジンで4群合格。締切分離、不明日時空欄、未確認状態保持、異AI発行・同一sourceの重複拒否・未選択保護、export identity/rev維持、旧キー拒否。公開形状Schema合格。この結果は基準版の試験であって候補版の実機結果ではない。

## 個人情報の扱い
公開証跡には合成データ、ツール・版、観測事実、件数、ハッシュのみ。実タスクのタイトルや説明、個人連絡先、研究候補、UID、認証トークン、Cookie、秘密URL、PC/スマホの生スクリーンショットやバックアップを含めない。利用者がAIに渡すのは個別選択した必要なタスクだけ。ログを共有する場合は必要なエラーコード・時間・件数のみ。

## 判定
規格・合成相互運用の純粋エンジン範囲は合格。全AI対応、実Career台帳での変換、外部通信、実機UI、Firebase実環境、PC/iPhoneの同期、7日試験は本作業では未検証。正式版承認は他項目と独立した実測に従う。
