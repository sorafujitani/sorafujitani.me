---
title: "AI AgentのセッションデータをGoで抽象化する"
description: "Claude Code・Codex・Pi・Grok・OpenCode・Kiroのセッションデータを比較し、Goのstruct・json.RawMessage・interfaceで共通の会話データへ変換する方法を紹介します。"
pubDate: 2026-09-07
tags: [go, cli, ai-agent, claude-code, codex, pi, opencode]
draft: false
---

[fujitani sora](https://x.com/sorafujitani)です。

AI Agentの過去の会話を検索するCLI「ccsession」を開発しています。

[以前の記事](https://zenn.dev/soramarjr/articles/4eb891ab20498e)ではClaude Codeの履歴検索を紹介しました。複数のAgentに対応する中で扱った、セッションデータの構造と、Goでの抽象化について書きます。

<https://github.com/sorafujitani/ccsession>

Claude CodeとCodexは、どちらもJSONLで会話を保存します。ただ、発言者や本文が入っている場所は異なります。Piは同じファイルの中に会話の分岐を持ち、OpenCodeではDBの複数レコードから1つの発言を組み立てます。

これらを横断して検索・表示するなら、各Agentのデータを読み、用途に合わせた共通の型へ変換する処理が必要です。

```text
Agent固有の保存データ
  ↓ AgentごとのGoのstructで受け取る
本文・発言者・時刻を取り出す
  ↓ 共通のMessageへ変換する
検索・表示
```

ccsessionは、この変換の実例として参照します。対象は[commit `14b3b13`](https://github.com/sorafujitani/ccsession/tree/14b3b131bbf54b85ea84a374c9407fdb65f4cc4c)です。公式ドキュメントで確認できる内容と、この実装が読み取る内部形式を区別して説明します。保存形式はバージョンによって変わります。

## 各Agentのデータ構造

| Agent | 保存形式 | Goで扱うときのポイント |
| --- | --- | --- |
| Claude Code | JSONL | `message.content`が文字列またはblock配列 |
| Codex | JSONL | 外側の`type`によって`payload`の構造が変わる |
| Pi / Oh My Pi | JSONL | メッセージやメタデータに加え、entry間の親子関係がある |
| Grok | メタデータJSONと会話の更新ログ | chunk単位のイベントを発言へ変換する |
| OpenCode | SQLite | messageとpartなど、複数の行から発言を作る |
| Kiro | 保存世代によってSQLite / JSON / JSONL | 同じAgentでも世代別の入力型が必要 |

以下は、同じ「テストの失敗を調べて」という発言が、それぞれどこに入るかを示した例です。架空のデータから必要なフィールドだけを載せています。JSONLも読みやすいように改行していますが、実際のファイルでは1レコードを1行に保存します。

Goの型は説明用に名前を付け、フィールドを絞ったものです。ccsessionからそのまま転載したコードではありません。各節に対応する実装へのリンクを付けています。

### Claude Code

<https://code.claude.com/docs/en/overview>

[公式ドキュメント](https://code.claude.com/docs/en/sessions#where-transcripts-are-stored)では、transcriptの保存先を`~/.claude/projects/<project>/<session-id>.jsonl`としています。各行には、メッセージ、tool use、メタデータなどが入ります。

userの発言は、次のような構造です。

```json
{
  "type": "user",
  "timestamp": "2026-09-01T10:00:01Z",
  "message": {
    "role": "user",
    "content": "テストの失敗を調べて"
  }
}
```

Goでは、外側のレコードと内側のmessageを分けて受け取れます。

```go
type ClaudeEntry struct {
    Type      string         `json:"type"`
    Timestamp string         `json:"timestamp"`
    Message   *ClaudeMessage `json:"message"`
}

type ClaudeMessage struct {
    Role    string          `json:"role"`
    Content json.RawMessage `json:"content"`
}
```

`json:"message"`などのstruct tagは、GoのフィールドとJSONのキーの対応を`encoding/json`に伝えます。tagの文字列自体にdecodeの機能があるわけではなく、標準ライブラリがそれを解釈します。

`Message`をポインタにすると、ゼロ値の`ClaudeEntry`へdecodeしたとき、`message`の欠落や`null`を`nil`で扱えます。メタデータの行を読む際に、メッセージがあるかどうかを判定できます。欠落と`null`を区別する型ではありません。

本文の`Content`は`string`にしていません。文字列のほかに、次のようなblock配列も扱うためです。

```json
[
  {
    "type": "text",
    "text": "テストの失敗を調べて"
  }
]
```

ここで使う[json.RawMessage](https://pkg.go.dev/encoding/json#RawMessage)は、JSON値をバイト列として保持し、decodeを遅らせるための型です。外側をstructへdecodeした後に、contentを文字列として読むか、block配列として読むかを決められます。

読み取り処理では、会話の行を選び、contentが文字列ならその値を、配列ならtext blockの本文を取り出します。この例から得る発言者は`user`、本文は「テストの失敗を調べて」です。時刻は外側の`timestamp`を使います。

ここでは外側の`type`から発言者を判定します。[読み取り実装の例](https://github.com/sorafujitani/ccsession/blob/14b3b131bbf54b85ea84a374c9407fdb65f4cc4c/internal/preview/preview.go#L507-L524)でも、この値を使っています。

### Codex

<https://github.com/openai/codex>

Codexはセッションログをrolloutと呼び、JSONLで保存します。[公式リポジトリのrecorder](https://github.com/openai/codex/blob/main/codex-rs/rollout/src/recorder.rs)が保存処理を持っています。

[Codex `rust-v0.63.0`の`RolloutItem`定義](https://github.com/openai/codex/blob/rust-v0.63.0/codex-rs/protocol/src/protocol.rs)では、`type`と`payload`を持ち、セッション情報や発言などを区別する形式を確認できます。このバージョンは形式の参照元であり、ccsessionの対応バージョンを限定するものではありません。

userの発言は、次のように`response_item`の中に入ります。

```json
{
  "type": "response_item",
  "timestamp": "2026-09-01T10:00:01Z",
  "payload": {
    "type": "message",
    "role": "user",
    "content": [
      {
        "type": "input_text",
        "text": "テストの失敗を調べて"
      }
    ]
  }
}
```

外側の`type`と、`payload.type`は別の情報です。外側が`session_meta`ならpayloadにはセッションIDやCWDが入り、`response_item`ならメッセージなどの応答項目が入ります。

Goでは、payloadを一度`RawMessage`で受け取ります。

```go
type CodexEntry struct {
    Type      string          `json:"type"`
    Timestamp string          `json:"timestamp"`
    Payload   json.RawMessage `json:"payload"`
}

type CodexMessage struct {
    Type    string          `json:"type"`
    Role    string          `json:"role"`
    Content json.RawMessage `json:"content"`
}
```

まず`CodexEntry`へdecodeし、外側の`Type`を確認します。`response_item`ならpayloadを`CodexMessage`へdecodeし、内側の`Type`が`message`か、Roleが表示対象かを確認します。contentから`input_text`・`output_text`の本文を取り出すと、この例はuserの「テストの失敗を調べて」になります。

```text
type: response_item
  → payload.type: message
    → payload.role: user
      → payload.content[].text
```

`switch entry.Type`は文字列に対するswitchです。Goのtype switchではありません。また、`RawMessage`はタグとpayloadの対応を型で保証しないため、タグの判定と内側のdecodeを両方行います。

### Pi / Oh My Pi

<https://github.com/badlogic/pi-mono>

[PiのSession File Format](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/session-format.md)では、セッションをJSONLで保存し、entry同士を`id`と`parentId`でつなぎます。1つのファイルの中で、過去の発言から会話を分岐できます。

メッセージのentryは次の形です。

```json
{
  "type": "message",
  "id": "a1b2c3d4",
  "parentId": null,
  "timestamp": "2026-09-01T10:00:01Z",
  "message": {
    "role": "user",
    "content": "テストの失敗を調べて"
  }
}
```

会話を取り出すための入力型と、分岐を追うための情報を合わせると、Goでは次のように表せます。

```go
type PiEntry struct {
    Type      string          `json:"type"`
    ID        string          `json:"id"`
    ParentID  *string         `json:"parentId"`
    Timestamp string          `json:"timestamp"`
    Message   json.RawMessage `json:"message"`
}

type PiMessage struct {
    Role    string          `json:"role"`
    Content json.RawMessage `json:"content"`
}
```

外側のTypeが`message`なら、内側を`PiMessage`へdecodeします。contentの文字列・block配列の扱いはClaude Codeと共通にできます。この例からも、発言者`user`と本文「テストの失敗を調べて」を取り出せます。

一方、会話の分岐は別途扱う必要があります。ファイル順にメッセージを並べる処理と、選択した末端のentryから`parentId`をたどる処理では、得られる会話が異なります。モデルに渡すcontextの復元には、分岐に加えてcompactionなどの解釈も必要です。

上の`ParentID`は分岐を扱うためのフィールドです。本文だけの共通型へ変換するなら、分岐関係は失われます。

<https://github.com/can1357/oh-my-pi>

[Oh My Piの仕様](https://github.com/can1357/oh-my-pi/blob/main/docs/session.md)もJSONLと親子関係を持ちます。メッセージの形は近い一方、表示名には`title`や`title_change`を使います。Piの`session_info.name`との違いはメタデータのreaderで処理し、本文の読み取りは共有できます。

### Grok

<https://github.com/xai-org/grok-build>

[Grok Buildの公式ドキュメント](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/17-sessions.md)では、セッションごとにメタデータの`summary.json`、会話の更新ログ`updates.jsonl`、モデル向けの`chat_history.jsonl`などを保存します。resume・restoreに使う会話ログは`updates.jsonl`です。

更新ログでは、userの発言が次のようなイベントに入ります。この例ではtimestampを省略しています。

```json
{
  "params": {
    "update": {
      "sessionUpdate": "user_message_chunk",
      "content": {
        "type": "text",
        "text": "テストの失敗を調べて"
      }
    }
  }
}
```

Goでも、この入れ子に対応するstructで受け取ります。短い中間構造には無名structを使えます。

```go
type GrokUpdate struct {
    Timestamp int64 `json:"timestamp"`
    Params    struct {
        Update struct {
            SessionUpdate string `json:"sessionUpdate"`
            Content       struct {
                Type string `json:"type"`
                Text string `json:"text"`
            } `json:"content"`
        } `json:"update"`
    } `json:"params"`
}
```

`sessionUpdate`が`user_message_chunk`ならuser、`agent_message_chunk`ならassistantとして扱い、`content.text`から本文を取ります。この例はuserの「テストの失敗を調べて」になります。

chunkは発言全体とは限りません。ccsessionの[更新ログreader](https://github.com/sorafujitani/ccsession/blob/14b3b131bbf54b85ea84a374c9407fdb65f4cc4c/internal/grok/grok.go#L308-L340)では、連続するassistantのchunkを1つの本文へつなげています。

ここではJSONをdecodeするだけでなく、イベントを発言単位へまとめる処理が必要です。どこで発言を区切るかは、読み取り側で決める変換規則になります。

### OpenCode

<https://opencode.ai>

[OpenCodeのドキュメント](https://opencode.ai/v2/docs/troubleshooting)では、通常のDB保存先として`~/.local/share/opencode/opencode.db`を案内しています。

会話の読み方はDBのschemaによります。ここでは、ccsessionが対応する`message`と`part`の関係を例にします。1つのmessageに、本文などのpartが紐づきます。

下記はDBの行をJSONで表した模式図で、保存ファイルそのものではありません。JSON列の`data`も展開しています。

```json
{
  "message": {
    "id": "msg-1",
    "data": {
      "role": "user"
    }
  },
  "parts": [
    {
      "message_id": "msg-1",
      "data": {
        "type": "text",
        "text": "テストの失敗を調べて"
      }
    }
  ]
}
```

Goでは、SQLで取得した行のうち、JSON列の内容をstructへdecodeします。

```go
type OpenCodeMessageData struct {
    Role string `json:"role"`
    Time struct {
        Created int64 `json:"created"`
    } `json:"time"`
}

type OpenCodePartData struct {
    Type string `json:"type"`
    Text string `json:"text"`
}
```

`message_id`でpartをmessageに対応付け、`message.data.role`を発言者にします。partのうちTypeが`text`の本文を集めると、この例はuserの「テストの失敗を調べて」になります。複数のtext partがあれば、それらを結合して1つの発言を作ります。

[読み取り実装の例](https://github.com/sorafujitani/ccsession/blob/14b3b131bbf54b85ea84a374c9407fdb65f4cc4c/internal/opencode/messages.go#L33-L71)では、SQLでmessageとpartを取得し、Go側で発言を組み立てています。このテーブル構造は、全バージョンに共通するとは限りません。

ファイルを1行ずつ読むAgentと同じなのは、変換後の発言データです。入力を読み出す操作までJSONLに合わせる必要はありません。

### Kiro

<https://kiro.dev/docs/cli/>

[Kiro CLIの公式ドキュメント](https://kiro.dev/docs/cli/chat/session-management/)には、セッションの自動保存、IDによる再開、exportなどが載っています。内部形式については、ccsessionが読み取る保存世代を分けて見ます。

[ccsessionのreader](https://github.com/sorafujitani/ccsession/blob/14b3b131bbf54b85ea84a374c9407fdb65f4cc4c/internal/kiro/kiro.go#L325-L409)は、classicのSQLite、v2の`sessions/cli/`、v3の`sessions/<bucket>/<session>/`を扱います。v3の`messages.jsonl`では、発言は次の形です。

```json
{
  "timestamp": "2026-09-01T10:00:01Z",
  "payload": {
    "type": "user",
    "content": "テストの失敗を調べて"
  }
}
```

この入力に対応するGoの型は、次のようになります。

```go
type KiroV3Entry struct {
    Timestamp string `json:"timestamp"`
    Payload   struct {
        Type    string `json:"type"`
        Content string `json:"content"`
    } `json:"payload"`
}
```

`payload.type`を発言者、`payload.content`を本文に変換すると、userの「テストの失敗を調べて」になります。

Codexにも`payload`がありますが、Codexの`payload.type: "message"`は項目の種類、Kiro v3の`payload.type: "user"`は発言者です。キー名が同じでも意味は異なるため、同じGoのstructを使う理由にはなりません。

v2は`kind`や`data.content`を持つ別の形です。[ccsessionのメッセージreader](https://github.com/sorafujitani/ccsession/blob/14b3b131bbf54b85ea84a374c9407fdb65f4cc4c/internal/kiro/kiro.go#L575-L645)も、v2とv3でdecodeを分けています。Agent名だけでなく、保存世代も入力型を分ける基準になります。これらの内部形式は、公式に安定性が保証された外部APIとは区別しています。

## Goで共通化する

各Agentから取り出したデータを、発言者・時刻・本文の共通型へ変換します。

```go
type Message struct {
    Role      string
    Timestamp time.Time
    Body      string
}
```

入力型には各Agentのフィールド名を使い、出力型には用途に必要な情報を持たせます。

各入力と共通型の対応を並べると、次のようになります。

| Agent | Roleの取得・変換 | Bodyの取得・変換 |
| --- | --- | --- |
| Claude Code | 外側の`type`から会話の行を選ぶ | `message.content`の文字列またはtext block |
| Codex | messageに絞ったうえで`payload.role` | `payload.content`のtext系block |
| Pi / Oh My Pi | `message.role` | `message.content`の文字列またはtext block |
| Grok | `sessionUpdate`から発言者へ変換 | `content.text`を必要に応じてchunk結合 |
| OpenCode | messageのJSON列にある`role` | 紐づくtext partを結合 |
| Kiro v3 | `payload.type` | `payload.content` |

時刻も、文字列やepoch値のまま表示側へ渡さず、readerで`time.Time`へ変換します。秒とミリ秒の違いや、時刻が記録されていない場合の扱いもここで決めます。不明な時刻をゼロ値で表すか、ポインタなどで明示するかは、利用側に必要な区別に合わせます。

共通の型を作るときは、元データを戻せるかも確認しておきます。このMessageには画像、tool call、分岐関係、token usageがありません。本文の検索や表示には使えますが、これだけでAgentのcontextを復元することはできません。

分岐を表示するならIDと親子関係、ツール実行を分析するならtool callとresultの対応が必要です。扱いたい情報を決めてから、共通の型に残すフィールドを選びます。

### interface

利用側が必要とするのが会話の一覧なら、readerのinterfaceは次の形にできます。

```go
type MessageReader interface {
    ReadMessages() ([]Message, error)
}
```

ファイルパスやDB接続は各readerが持ちます。利用側は、保存形式を意識せずに読み取れます。

```go
// 各readerがReadMessages() ([]Message, error)を実装している場合
var reader MessageReader = &ClaudeReader{Path: "session.jsonl"}
messages, err := reader.ReadMessages()

// DBを読むreaderにも差し替えられる
reader = &OpenCodeReader{DB: db}
messages, err = reader.ReadMessages()
```

Goでは`implements`宣言は不要です。[必要なメソッドがあればinterfaceを満たします](https://go.dev/ref/spec#Implementing_an_interface)。ポインタreceiverで実装した場合は、例のように`&ClaudeReader{...}`を渡します（[method setの規則](https://go.dev/ref/spec#Method_sets)）。

### 入力の変更とエラー

[json.Unmarshal](https://pkg.go.dev/encoding/json#Unmarshal)で、次の型に読み込む場合を考えます。

```go
var input struct {
    Role string `json:"role"`
}
err := json.Unmarshal(data, &input)
```

| 入力JSON | 結果 |
| --- | --- |
| `{"role":"user","extra":1}` | `Role`は`"user"`。未知の`extra`は無視 |
| `{}` | `Role`はゼロ値の`""` |
| `{"role":123}` | stringに数値を入れられずエラー |

decodeの成功だけでは不十分で、roleや本文も確認します。readerの戻り値では、検索対象外と読み取り失敗を区別します。

| 状況 | 扱い |
| --- | --- |
| 画像だけの発言 | 本文検索の対象外としてスキップ |
| ファイルを開けない・JSONが壊れている | エラーを返す |

失敗まで空のMessageにすると、利用側が「会話がない」と「読めない」を区別できなくなります。

### テスト

同じ「こんにちは」というuser発言を、Claude Code・Codex・PiそれぞれのJSONで用意します。入力と変換関数を組にして、同じMessageになることを確認するテーブル駆動テストです。

`claudeJSON`・`codexJSON`・`piJSON`は各節で示した構造のfixture、`decodeClaude`・`decodeCodex`・`decodePi`は対応する変換関数です。本文にはテスト部分だけを載せています。[fixtureと変換関数を含むサンプル](/examples/agent-data/normalize_test.go)は、ccsessionに依存しない1ファイルです。例を絞るため、MessageはRoleとBodyだけを持ち、時刻や分岐は扱いません。

```go
func TestNormalize(t *testing.T) {
    cases := []struct {
        name   string
        raw    string
        decode func([]byte) (Message, error)
    }{
        {"Claude Code", claudeJSON, decodeClaude},
        {"Codex", codexJSON, decodeCodex},
        {"Pi", piJSON, decodePi},
    }
    want := Message{Role: "user", Body: "こんにちは"}
    for _, tc := range cases {
        t.Run(tc.name, func(t *testing.T) {
            got, err := tc.decode([]byte(tc.raw))
            if err != nil {
                t.Fatal(err)
            }
            if got != want {
                t.Errorf("got %#v, want %#v", got, want)
            }
        })
    }
}
```

サンプルを`normalize_test.go`として保存し、Go環境で次を実行すると、Agent別に3つのサブテストが動きます。

```sh
go test normalize_test.go -v
```

入力の形は異なっても、変換後の期待値は共通です。ここでは正常系だけを確認しています。画像だけの入力や未知のイベントを扱う場合は、対象外として除くのか、エラーを返すのかを決め、その規則をテストへ追加します。

## まとめ

Agentのセッションデータは、入れ子のJSON、chunk単位のイベント、木構造、DBの関連レコードなど、形も意味も異なります。

Goでは、Agentや保存世代ごとのstructで入力を受け取り、形が変わる部分を`RawMessage`で扱えます。そこから必要な情報を共通のMessageへ変換し、読み取り操作をinterfaceとして利用側へ渡します。

入力型はAgentの仕様に合わせ、出力型は読みたい情報に合わせる。この境界を分けることで、Agentごとの違いをreaderに収めながら、検索や表示の処理を共有できます。
