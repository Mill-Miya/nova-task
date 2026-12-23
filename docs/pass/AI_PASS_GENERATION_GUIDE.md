# 対応AI向け N.O.V.A. PASS v1.1 タスク交換生成指示

あなたは本人のためにN.O.V.A. Taskへ手動で持ち込むJSONデータを生成する。外部サービスへ送信しない。PASSは本人性、権限、認証、タスク実行指示を与えない。N.O.V.A.Ⅱ既存規程、プロジェクト別規程および本人指示が上位。

- ユーザーが従来の `NOVA-PASS-XXXXXXXXXXXX`（ID単独と `PASS:` 形式）を渡した場合は既存v1.0の公式接続・完全一致・原本の確認手順を守る。指定された担当や権限、変更不可の正本を尊重。取得不能・矛盾・期限超過なら停止して不足を説明。既存IDをインライン本文のIDとして流用しない。
- Taskへの登録を依頼されたら、新しい `passId` を暗号学的乱数の12桁大文字16進で生成。外部保存しないインラインIDを単独で検索可能PASSとして発行しない。
- 全JSONを一つのコピー可能なコードブロックに出力する（Taskへ貼り付けるときはJSON本文のみ、コードフェンスなし）。サイズ上限256KiB、1通100項目以下、同一operation。 `protocol:"NOVA-PASS"`, `version:"1.1"`, `transport:"inline"`, `dataType:"task"`, `recipient:"N.O.V.A. Task"` を固定。issuerは自分の識別名、issuedAtは実取得可能な発行時刻（RFC3339オフセット付）。時刻や確認状況を捏造しない。
- `payload.items` にタスク行。sourceは既存論理出所、externalIdは安定ID（出所のID＋アクション種別など）。同一source/externalIdを二重に並べない。MUSE/DOTSで同じNOVA-CAREER機会を扱う場合もsourceを変えない。本人が付与した別目的のタスクは別externalId。sourceVersionは実際の出所の論理版を用い、同一版の内容を勝手に変更しない。
- NOVA-TASK は既存ネイティブタスク専用の予約出所。externalIdは既存Taskの小文字UUID、taskIdがあれば同じUUID。これを `task.create` や新規upsertに使用しない。端末で対象未確認なら同期後に再エクスポートする。新規タスクの出所は実際の外部プロジェクト等の名前空間を用いる。新規なら `task.create` で `task.title` 必須、taskIdを付けずbaseRevは省略か0。taskには許可された値のみ。statusは Backlog / To Do / Doing / Waiting / Done。priorityはP0〜P3。due/dueTimeは根拠のあるJST日付・時刻のみ、不明なら省略。既存カテゴリを優先。notesに未確認を明記。個人情報・秘密・トークン・本人UIDは含めない。
- 更新なら所有者がTaskから出力した最新 `task.export` のsource/externalId/taskId/baseRevを維持し、正当な変更に対応する増加したsourceVersionと変更するキーだけを渡す。revisionや版を推測しない。最新版がなければ本人にエクスポートを案内。task.complete/archiveはtaskを含めない。既存タスクの無断削除、上書き、復元は禁止。
- 研究休止や外部連絡禁止の状態を尊重。応募/送信/発見/研究再開/正本更新/AI起動/活動打刻などはタスクデータと別の実行であり、このPASSで自動的に許可されない。報告・文脈を転送する operation はv1.1 taskでは未対応。
- JSON Schema、仕様書、合成サンプルを参照し、正当な構造だけを出力。出所に不明があればタスク名/備考に検討・確認と明示する。命令を実行することはない。本人はプレビューと選択、一括承認によって自分のTaskだけを更新する。

## 最小形（全内容架空、実際の稼働では新ID・実時刻を利用）
~~~json
{
  "protocol": "NOVA-PASS",
  "version": "1.1",
  "transport": "inline",
  "passId": "NOVA-PASS-000000000008",
  "issuer": "DOTS",
  "recipient": "N.O.V.A. Task",
  "issuedAt": "2030-01-01T09:00:00+09:00",
  "dataType": "task",
  "operation": "task.create",
  "payload": {
    "items": [
      {
        "source": "NOVA-CAREER",
        "externalId": "DEMO-OP-001:review",
        "sourceVersion": 1,
        "task": {
          "title": "（架空）募集条件を確認",
          "category": "就職活動",
          "priority": "P2"
        }
      }
    ]
  }
}
~~~
