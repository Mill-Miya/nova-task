# 実Chromiumプロファイル再起動・IndexedDB保存失敗の追加QA

2026-12-24 02:53 JST / v0.6.1 公開実装コミット `97019c3346e2bbd7eb3a023f379a3de9c20c2537`。既存の[実ブラウザSDK・IndexedDB 3項目](RTDB_BROWSER_SDK_QA_JA.md)に続く独立隔離試験。実アカウントや本人のブラウザプロファイルは使用せず、本番データ・Rules・Firebase認証・公開アプリの変更なし。

## 実行結果：3/3合格

| 試験 | 実操作・検証 | 判定 |
| --- | --- | --- |
| プロファイル持続性 | 新規一時ディレクトリのChrome persistent context Aを起動し、ローカルFirebase Emulatorへ架空タスク送信・Bへの差分同期。Aをofflineにし旧版編集と独立新規作成を実IndexedDBのpendingに保存。Aのpersistent contextを正常終了し、Bから競合対象を更新。固定localhost originと同一の一時プロファイルで新たにChromeを起動し、Sync開始前のrecords/pending全体が終了直前とdeep-equalであることを確認 | 合格 |
| SDK再開と競合・未送信処理 | 再起動したAで実SDK接続・Syncを開始し、Bの新revisionを受信、Aの旧版draftを競合として保持。独立したオフライン新規タスクは送信・Bに反映され、op IDとack一致を確認 | 合格 |
| 保存エラー時の元データ保護 | Sync停止・追加pending保存後の元状態を取得。実IDBの`IDBObjectStore.prototype.put`に一時的に`QuotaExceededError`を注入し、Store処理がそのエラーで拒否されることと、保存前後の状態がdeep-equalであることを確認。別試験でネイティブput要求直後に実`transaction.abort()`し、エラー拒否・元状態の保持を確認。既存pendingのop IDが不変、新しい2 draftが残らないことを確認。注入は各操作のfinallyで元に戻す | 合格 |

原記録 [BROWSER_PROFILE_RESULT.txt](rtdb-emulator/sdkqa/BROWSER_PROFILE_RESULT.txt) は実出力のまま（パス等の編集なし）。実行ハーネスも元コードとバイト一致。

これはChrome persistent context（独立新規profileを持つブラウザ）を**正常終了して起動し直す試験**であり、前回の同一コンテキスト内のページ終了・再生成とは異なる。OS再起動、ブラウザ異常強制終了や停電までを検証したものではない。容量不足例外は意図的なテスト注入であり、実ディスクの容量を枯渇させていない。中断試験は実ChromiumのネイティブIndexedDBトランザクションを明示abortしたもの。

## 実環境・隔離・再現

Linux x86_64、Node 24.24.0、Playwright 1.62.1、Chrome for Testing 151.0.7922.34、Firebase RTDB Emulator v4.11.2 / Java 21。固定npm SDK: @firebase/app 0.16.8、@firebase/database 1.1.8（Firebase 13.5.1の依存マップを照合済み）。[実SDK基本試験](RTDB_SDK_QA_JA.md)および[実Chrome統合試験](RTDB_BROWSER_SDK_QA_JA.md)と同じローカルSDK/Sync/Store/module検証手順、私的に合成したRules、新規架空プロジェクトnamespace。IDBはfake-indexeddbでなく実Chromiumのネイティブストレージ。

固定HTTP originは127.0.0.1:19003、Emulatorは127.0.0.1:19002。同一originを維持してプロファイル再開を比較する。外部通信を制限するCSP、HTTPルートの許可リスト、Chrome外部名前解決禁止、sandbox有効、Service Worker無効、Node SDK監査と同じ実認証使用禁止スタブと合成本人ラッパーを維持。合成本人ラッパーはaccess/schemaのSDK実ローカル読取りを行う。本試験用Chrome profileは専用一時ディレクトリを新規作成して用い、finallyで当該ディレクトリのみ削除する。他プロファイル・個人データの参照・消去・既存ブラウザの強制終了は行わない。

| 成果物 | SHA-256 |
| --- | --- |
| `browser-profile-tests.cjs` | `8a76aaf2129e86cc55cce5370384b14d46c937d75f8cfa95298a4ba27c39c7a4` |
| `run-browser-profile.py` | `c31e39d3cd367e5864a7e1d13089985a1216856ebf33a38589e25e622f798b30` |
| `BROWSER_PROFILE_RESULT.txt` | `5ca5cfe391901efc188085825cd5f55737aa8f46e7db0eb5bfae0e21c0f14050` |

[実Chrome統合試験の再現手順](RTDB_BROWSER_SDK_QA_JA.md)の隔離環境をそのまま用い、追加の2コードを `rtdb-qa-demo/sdkqa/` に配置する。Chromeの公式配布物やNode依存は同じものを再利用できる。先行browser-driver.mjsも必要。ポート占有時は既存プロセスを終了せず未検証として扱う。ローカル限定:

```sh
NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost HTTPS_PROXY= HTTP_PROXY= ALL_PROXY= https_proxy= http_proxy= all_proxy= timeout 135 python3 run-browser-profile.py
```

## 残課題

実アイフォンや実PCのOSプロファイルによる試験、Safari、実ユーザー認証、実物理ネットワーク断、容量枯渇、プロセス強制終了/OS再起動/電源断、個人データによる実用試験、実利用枠・請求値、7日試験は未確認。今回の結果はv1.0受入のうち隔離環境での保存耐障害性の証跡であり、本番運用の正式合格を意味しない。
