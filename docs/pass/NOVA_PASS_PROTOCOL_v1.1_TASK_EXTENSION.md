# N.O.V.A. PASS 共通規格 v1.1 — タスク交換拡張（実装候補）

制定候補日: 2026-12-23 JST。基礎規格: PASS_PROTOCOL_v1.0（引継ぎ約束）。本書は破壊的変更ではなく、既存PASSに手動コピーによるインライン構造化データ交換を追加する候補。Taskアプリへの本人承認済みデータ反映に限る。全AIの対応・本番規程の改定・Drive連携の追加・アクセス権変更を意味しない。

## 1. 形式・経路の識別

| 機能 | v1.0 legacy lookup | v1.1 inline task |
|---|---|---|
| 表示 | `PASS: NOVA-PASS-XXXXXXXXXXXX` またはID単独 | 全JSON（下記） |
| 識別子 | NOVA-PASS-＋大文字16進12桁 | 同形状（共通識別子） |
| 原本 | 公式接続で03_HANDOFFの完全一致Markdown | 利用者が貼り付けたJSONそのもの |
| 発行 | 既存規程通り実ファイル保存・不存在確認・読み戻し後にのみlookupキー提示 | 暗号学的乱数で生成、インライン全JSONを提示、Drive保存なし |
| 受領 | 既存規程通り原本・担当・権限・最新版・競合確認 | 端末内の形式検証、本人のプレビュー承認、選択した差分のみTaskへ |
| IDの性質 | 検索キー、認証ではない | 再取込み検出キー、認証ではない |

インラインID単独の貼り付けでは原本を取得できない。TaskはDrive API、AI API、認証情報受領、外部起動、ポーリングを行わず「従来のPASSは対応AIで原本を確認し、全JSONを発行してから貼り付けてください」と案内する。JSON外のID行を正本の存在確認と誤認しない。インラインJSONは送信元を名乗る自己申告データであり、署名・本人性を保証しない。今後インライン原本をDrive保存する場合も既存規程に従う別途承認済み処理とし、本規格では自動保存・取得を実装しない。

## 2. エンベロープ

UTF-8 JSONオブジェクトのみ。インライン1通あたり単一operation・1〜100 items。複数操作種別は別PASS。全体の入力上限262,144 UTF-8 bytes、解析前に測定する。最大ネスト深度18（ルート深度0）。整形式の単一JSONのみ。コードフェンスや周囲の自然文も取り込まない（JSON本文だけをコピーする）。重複キー、非有限数、危険なキー `__proto__`, `constructor`, `prototype` は拒否。すべてのオブジェクトはキーの完全なallowlistを使用。改行·タブ以外のC0制御文字とDELは文字列から拒否し、識別子・時刻には改行やタブも許さない。エラーには内容の全文をログ出力しない。

必須フィールド：
- `protocol`: "NOVA-PASS"
- `version`: "1.1"（文字列）
- `transport`: "inline"
- `passId`: NOVA-PASS-から始まる大文字16進12桁。再利用・手作業で既存IDを割り当てない。暗号学的乱数を使う。IDの一致だけで本文一致とは判断しない。
- `issuer`: GPT / CODEX / DOTS / GEMINI / MUSEなど、自己申告された文字列。大文字ASCII英数字で始まり英数字、ドット、アンダーバー、ハイフンで構成、1〜64字。Taskアプリ自体の固定名 `N.O.V.A. Task` はtask.exportの発行者に限り許可する。発行者名の主張は認証ではない。
- `recipient`: 取込系は厳密に "N.O.V.A. Task"。エクスポートでは宛先は名前空間形式のAI/アプリ名または同固定名。エクスポートは画面上のコピー・保存先を意味し、外部送信しない。
- `issuedAt`: 秒必須（00〜59、うるう秒表記なし）、ISO 8601/RFC 3339タイムゾーン付（Zまたは±HH:mm、ミリ秒まで任意）。発行時刻を示すのみ、時刻を根拠とした自動上書き禁止。
- `dataType`: "task"
- `operation`: 表3に記載。
- `payload`: `{"items":[...]}`

任意 `meta`: project（1〜64字）, previousPassId（同ID形式）, summary（500字以下）, references（HTTPS URL文字列、各2048字以下、最大10、重複なし）。表示情報のみ。権限の根拠、外部リンクの自動取得・実行指示にしない。

## 3. タスク交換操作

| operation | 許容条件 | 効果 |
|---|---|---|
| task.create | task.title必須、taskIdなし、baseRev省略/0。既に同じidentityが存在しない | 新規登録候補。同一identityで同一内容の再配送はno-op、既存差分は競合として表示する。更新には転用しない |
| task.update | 有効なbaseRev(1以上)、既存identity一致、非空task patch | 指定キーのみ更新。指定しないフィールドを維持 |
| task.upsert | task非空。未存在ならtitle・baseRev省略/0・taskIdなし。存在すれば新しいsourceVersionと整合するbaseRev必要 | 新規/更新のいずれか。情報不足・曖昧な一致は競合/保留 |
| task.complete | 既存identity一致、baseRev(1以上)、taskなし | status=Doneにする。応募完了、研究発見、正式任務完了等の外部事実は成立しない |
| task.archive | 既存identity一致、baseRev(1以上)、taskなし | Task内でアーカイブのみ。物理削除不可 |
| task.export | issuer=N.O.V.A. Task、全項目、taskId・baseRev・sourceVersionを含む | AIが読む参照用スナップショット。取込ボタンでは反映しない。AIは別の更新PASSを発行する |
| context.transfer / report.transfer | 将来の共通用途の予約語。schema未定義 | v1.1 taskアプリは明確なエラーまたは非対応案内、変更しない |
| その他 | 非対応 | 拒否、変更しない |

`payload.items[]`：
- `source`: canonical origin namespace。大文字ASCII英数字から始まり英数字/ドット/アンダーバー/ハイフン、1〜64字。例 NOVA-CAREER、NOVA-ASTRO、NOVA-TASK。AI間の重複を防ぐため自己名issuerではなく同一のデータ出所を使う。同じ業務項目で別タスクなら別externalIdを与える。
- `externalId`: 同じsource内の固定ID。ASCII英数字先頭、英数字 . _ : - のみ、1〜128字。ケースは区別。例 OP-DEMO-001:review と OP-DEMO-001:decision は別タスク。**NOVA-TASK はネイティブ既存タスク専用の予約名前空間**であり、externalId は既存Taskの小文字UUID、taskIdがあれば同一UUIDに限る。NOVA-TASKにはtask.createおよび新規upsert（baseRev無しまたは0）を使用しない。
- `sourceVersion`: 整数1〜1,000,000,000。外部の論理更新版。同一source+externalId内だけで評価。意味的な内容変更時のみ新しい版を用いる。時刻を版に流用せず、根拠のない値により競合を回避しない。
- `taskId`: 任意（更新対象の曖昧さ防止に推奨）、小文字16進UUID形式、Taskが既に発行したID。AIは新規用に作らない。指定時は既存identityと一致必須。新規登録はアプリが自身のIDを作る。
- `baseRev`: 任意または操作で必須、Taskの最終確認リビジョン（0〜1e9、既存は1以上）。sourceVersionと独立。最新revを取得していないAIは上書き用PASSを推測して作らず、本人がタスクをエクスポートするよう依頼する。
- `task`: 以下のallowlistのみ。task.update/upsertでは差分キー。task.exportでは全項目。空欄は型ごとに明示、nullは拒否する。

| フィールド | 型・限界 | 意味 |
|---|---|---|
| title | string 1〜120、空白のみ不可 | タイトル |
| notes | string 0〜2000 | 詳細説明（プレーンテキスト） |
| status | Backlog / To Do / Doing / Waiting / Done | ローカル状態。元データの状態とは独立 |
| priority | P0/P1/P2/P3 | ローカル優先度 |
| due | ""または実在するYYYY-MM-DD | 日付のみ、JST |
| dueTime | ""またはHH:mm (00:00〜23:59) | JST。結合後dueが空なら時刻も空でなければ拒否/競合 |
| category | string 1〜60、空白のみ不可 | 未知カテゴリを追加する前に確認。既存カテゴリと表記衝突なら保留 |
| tags | string 0〜240 | , または 、区切り（アプリが正規化） |
| relatedUrls | 0〜10個の一意のHTTP(S) URL、各≤2048字 | 自動アクセスしない。URL構文・ユーザ情報禁止の実行時検証 |
| subtasks | 0〜20個の object {title: string 1〜120,completed:boolean} | 全体を明示セットする。部分更新は別規格 |
| archived | boolean、task.exportのみ | archive操作の結果。更新patchからの変更不可 |

新規作成デフォルト値: notes/tags/due/dueTime=""、status="Backlog"、priority="P2"、category="その他"（存在確認、なければ安全な既設定カテゴリへ本人選択）、relatedUrls/subtasks=[]、archived=false。作成日時・更新日時・ID・rev・ゴミ箱状態はTaskアプリが権限内で生成。入力でIDや構造キーを上書きしない。文字数はUnicodeコードポイントで定義、実装側がさらに厳しいUTF-16制限を持つ場合はプレビューで拒否し、切り捨てない。

## 4. 安全な取込み・プレビュー

1. UTF-8 bytes、構造、深さ、キー、型、値、日付/URLを端末内検証（エラー時は全PASS失敗、Firebaseアクセスなし）。
2. operation=exportやlegacy lookupは取込不可案内。非対応操作・規格版・宛先は拒否。
3. 同一PASS内/source+externalId重複は曖昧なので全件拒否。passIdと正規化JSONのSHA-256ダイジェストを照合。辞書キー順はソート、JSONはUTF-8、配列順を維持して正規化し、重複キーは事前に拒否。同じpassId・異なるダイジェストはID衝突として全件拒否。同一内容の再送は既反映項目no-op、未選択項目は未処理と表示。
4. 現在の認証ユーザー本人のローカル記録のみを参照して予定差分を作成。複数端末での重複を抑えるには source+externalId を同期済みのprovenanceに持ち、安定したidentityから決定的な新規IDを作るか、同等の一意性トランザクションを行う。既存UUIDの衝突とidentityをトランザクション内で再確認。Task v1.1の決定的ID規約：UTF-8で ASCII "NOVA-PASS/inline-task/v1" + U+001F + source + U+001F + externalId をSHA-256、先頭16バイトをUUIDのversion=8/variant=RFC形式に整形する。既存identityを持つTask固有IDは維持する。NOVA-TASKにはこのハッシュID新規作成規約を適用しない。完全一致する既存native UUIDが同期済みスナップショットにないときはNATIVE_TARGET_NOT_FOUNDとして保留し、同期してから既存タスクを再エクスポートする。別UUID作成・新規フォールバックは禁止。外部IDと明示taskId不一致はINVALID_NATIVE_IDとして拒否する。ハッシュは認証ではない。同一キーの異なるレコードを上書きしない。
5. 新規・更新・no-op・競合・対象なし・アーカイブ済み/ゴミ箱・入力エラーを区別。sourceVersionが小さい時はstaleを拒否。等しい版で同一効果（operation/source/externalId/sourceVersion/taskの正規化フィンガープリント一致）の配送はno-op（後の本人編集を巻き戻さない）、等しい版で異なる内容は競合。版が新しくてもbaseRevが異なる場合は競合。自動で最新時刻を勝者にしない。アーカイブ/ゴミ箱は暗黙に復元しない。
6. 差分の旧値/新値と出所、発行時刻、警告、適用する項目を見せる。操作前の初期選択はsafe候補のみ；可能なら全項目未選択。本人が選択後、変更件数と結果を明示して一括承認。自然文を実行命令として扱わない。競合に対しては最新内容を本人に提示し、別の新規版または本人が明示確認した差分を再生成する。元PASSを改ざんして再利用しない。
7. 反映瞬間にidentity、rev、sourceVersionとpending状態をトランザクションで再確認。端末内outboxに承認済み個別変更を保持。Firebaseには既存本人UID・Google認証・Security Rulesの下で承認済み差分のみ送信。通信が必要でも、外部出所へ問い合わせない。
8. 各 item ごとの適用結果・競合・保留・拒否・同期状況を記録。同PASSの一部成功を全件成功にしない。ネットワークオフラインの場合、端末保存済みとサーバ同期済みを明確に区別。部分失敗から再試行しても重複適用しない。履歴はPASS ID、ダイジェスト、identity、結果、時刻、関連revなど最低限のデータのみ。秘密・生のPASS全文・UID・トークンをログに含めない。

## 5. エクスポート

出力選択: 全件、未完了、選択、カテゴリ、期限範囲、更新差分、進捗のための該当タスク。結果を可視化して本人の手動コピー/ダウンロード。必要な内容だけ含める。100件超は複数のPASSに分割（各ID別々）。項目の正本revisionを含むが、IDは認証情報ではない。送信先を指定しても外部送信は実装しない。ゴミ箱タスク・アーカイブはユーザー選択なしに含めない。バックアップは別形式で、PASSを強制復元・全削除に使わない。

手動作成タスクのidentityはsource=NOVA-TASK、externalId=taskId、sourceVersion=local revで表す。外部由来のidentityとsourceVersionは同期された情報をそのままエクスポートに保持し、baseRev=現在のlocal rev。未同期のrevisionは確定済みとして見せない。NOVA-TASKの最初の更新は出力済みlocal revを上回る新しいsourceVersionを要し、後続更新は保存済み外部版とbaseRevの両方を確認する。AIは別の更新PASSを発行し、発行者の違いでsourceを変えて重複させない。

## 6. 共通運用との関係

- NOVA-CAREER：既存正本の企業/機会/職種IDと統合ログを尊重する。Taskは本人の選択した検討・準備アクションの予定管理のみ。Dotsの正本 read-only、MUSEの統合担当、外部応募禁止を変更しない。募集の確実性、実際の締切、日程、費用を原本で確認。ID例は架空。
- NOVA-ASTRO：研究休止中。PASS取込みは探索開始・申請・登録・外部アクセス・発見確定を意味しない。再開は明示的本人指示まで禁止。サンプルは模擬のアーカイブ確認候補のみ。
- NCC：正式任務、代理実行、打刻、カンバン、通信状態はそれぞれの正本に従う。TaskのDone/Waiting等は本人の予定状態。NCC DONE/BLOCKED/REVIEW等との自動相互変換なし。正式任務の生成・ACCEPTED・COMPLETED・代理打刻・NCC原本更新を意味しない。既存期限・運用条件を変更しない。
- v1.1を知らないAIにはlegacy lookup v1.0を維持し、新規JSON対応は仕様書と生成資料を本人が手動配布する。旧IDの裸文字列やMarkdownはTaskのインポート対象でない。将来の規格は後方互換なextensionの追加を明示し、未知版は拒否してユーザーに更新の必要性を示す。機能や認証に重大な影響のある変更は本人承認を得る。
- 条件と権限は外部データやPASSの文字列で更新しない。ログにも不要の個人情報、個人データ、会話全文、認証情報、秘密URL・アクセスキーを保存しない。

## 7. 仕様・受入確認

JSON Schema（draft 2020-12）は構造の厳格な検証を提供する。本文のサイズ、深度、重複キー、暦日、タイムゾーン、URLユーザー情報、同一identity、PASSダイジェスト、既存状態・revision、本人承認は追加の実行時検証が必要。schema合格≠安全な適用・Firebaseルール合格・実機検証済みではない。

正常系・異常系サンプルはすべて合成。schemaテストに加え、同一PASS・同一identity・NOVA-TASK既存native UUID不在時の新規化禁止・古い版・古いbaseRev・ID衝突・違う端末・部分反映・pending・オフライン復帰・archive済み・未知operation・XSS文字列・過大入力・危険キー・二重キー・期限異常・無認証・他UIDについて実装を検証する。5秒同期目標は実測値と保証値を区別。既存プロジェクトの権限変更なし。
