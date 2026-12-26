# 狐の窓 — Kitsune Window

創作世界をブラウザ越しに覗き見する仕組み。

時刻・季節・年中行事に連動してキャラクターが生活しており、URLを開くたびに「今日のその世界」が見える。

- **プル型** — プッシュ通知なし、会いに行く体験
- **ログイン不要** — URLを開けば今日も居る
- **PWA対応** — ワールドごとに独立したPWAとしてホーム画面に追加できる
- **3種類のステージ** — PNG立ち絵（推奨）・VRM・Live2D から選択
- **窓屋さん付き** — 絵か VRM を落として台本を書くと、置くだけで動く窓が zip で手に入る頁（組み立ての道具は要りません）

**📖 [狐の窓 トリセツ](https://okitsune.yumeyadori.com/torisetsu/)** — 窓屋さんでの作り方から、設定ファイルの書き方まで。すぐ触ってみたい人は、[窓屋さんの店先](https://okitsune.yumeyadori.com/mise/)へどうぞ。

## クイックスタート

```bash
# 1. このリポジトリを fork して、クローン
git clone https://github.com/your-name/kitsune-window.git
cd kitsune-window
npm install

# 2. 開発サーバーを起動（サンプルワールドが動く）
npm run dev
```

> fork しておくと、エンジンの更新を `git pull` で取り込めます。

ブラウザで `http://localhost:5173` を開くと、サンプルキャラ3人の掛け合いが見られます。

| 住所 | 開くもの |
|---|---|
| `/` | 窓（`?world=` でワールド切り替え） |
| `/mise/` | 「指組狐の窓屋さん」の店先。鈴紐の玉を六つ灯すと、奥の窓が開く |
| `/madoya/` | 作る頁。子を迎え（立ち絵は八人、VRM は五人まで。一度に立つのは三人）、台本を書いて、窓を zip に書き出す |

### 組み立てずに作るなら — 窓屋さん

`/madoya/` では、ファイルを落として選ぶだけで窓を作れます。

1. VRM か立ち絵（PNG・WebP・JPEG）を落とす。「見本の三人から始める」でも始められます。VRM は、子の札の「重さ」から軽くできます
2. 台本を書く
3. 背景・額縁・待つ間の絵などを選ぶ（飛ばしてもよい）
4. zip に書き出し、中身を全部、自分のサイトに置く

落としたファイルはブラウザの中だけで使い、どこにも送りません。書きかけは、そのブラウザに自動でしまわれます。

## 自分の世界を作る

### 1. ワールドフォルダを作成

`public/worlds/example/` をコピーして、自分の世界観名にリネームします。

```
public/worlds/myworld/
├── world.json          ← ステージ種別・キャラ定義
├── characters/         ← キャラ素材（このワールド専用）
├── talks/              ← トーク（テキストで記述、自動でJSONに変換）
│   ├── define.txt      ← 簡易トーク記法の日→英変換テーブル
│   └── talks.txt       ← トーク本文
└── scenario/           ← 自動生成（Git管理外）
```

### 2. world.json を編集

ステージの種類（`type`）、キャラクター、背景を定義します。

> **PNG がおすすめです。** ライブラリ不要で最も軽量、サンプルワールドもこの形式です。
> VRM も使えます。一人ぶんのファイルが大きいので、初めて開く時は少し待ちます（二回目からは、端末が覚えています）。

**PNG立ち絵**（推奨。最軽量、ライブラリ不要）:
```json
{
  "type": "png",
  "background": {
    "image": "bg.png",
    "color": "#1a1a2e"
  },
  "characters": {
    "mychar": {
      "base": "characters/mychar/base.png",
      "expressions": {
        "normal": [],
        "smile": ["characters/mychar/smile.png"]
      }
    }
  }
}
```

`path` を使うと素材パスのプレフィックスを省略できます:
```json
{
  "type": "png",
  "characters": {
    "mychar": {
      "path": "characters/mychar/",
      "base": "base.png",
      "expressions": {
        "normal": [],
        "smile": ["smile.png"]
      }
    }
  }
}
```

1枚モード（`base`）では、トークで向きが指定されると自動的に左右反転して表示します（元画像が左向きの前提）。

左右で素材が異なるキャラ（和服・オッドアイ等）は、向き別に定義できます。`path` は向き別モードでも使えます（各向きに独自の `path` がなければ親の `path` が適用されます）:
```json
{
  "type": "png",
  "characters": {
    "mychar": {
      "path": "characters/mychar/",
      "bases": {
        "left": {
          "base": "left.png",
          "expressions": { "normal": [], "smile": ["left_smile.png"] }
        },
        "right": {
          "base": "right.png",
          "expressions": { "normal": [], "smile": ["right_smile.png"] }
        }
      }
    }
  }
}
```

> `tools/png-define.html` を使えば、画像をドラッグ&ドロップしながら定義JSONを組み立てられます。

**アニメーション機能:**

PNGステージでは瞬き・口パク・呼吸が自動で動きます。さらに以下の応用設定が可能です:

| プロパティ | 説明 |
|---|---|
| `blink` | 瞬きフレーム配列（2〜6秒間隔で自動再生） |
| `blinkFrameMs` | 1コマの表示時間（デフォルト90ms、PNG定義ツールのスライダーで調整可） |
| `mouth` | 口パク画像（セリフ中に自動開閉） |
| `noBlink` | 瞬きをスキップする表情名の配列（目を閉じた表情用） |
| `expressionBlink` | 表情ごとに異なる瞬きフレームを指定 |
| `expressionMouth` | 表情ごとに異なる口パク画像を指定 |
| `height` | 立たせる高さ（窓の幅に対する %）。小さい絵もこの高さになり、吹き出しは頭の上に出る |
| `margin` | 絵のまわりの透けた余白 `{ top, right, bottom, left }`（絵に対する割合 0〜1）。`height` がある時だけ |
| `pictures` | 表情ごとに、絵を丸ごと差し替える `{ "表情名": { "base": "...", "height": 80 } }`。`blink`・`mouth` も中に書ける |

**Live2D**（Cubism Core を外部CDNから読み込みます）:
```json
{
  "type": "live2d",
  "characters": {
    "mychar": {
      "model": "characters/mychar/mychar.model3.json",
      "displayRatio": 0.3,
      "directions": {
        "left":   { "AngleX": -30, "BodyAngleX": -20 },
        "center": { "AngleX": 0,   "BodyAngleX": 0 },
        "right":  { "AngleX": 30,  "BodyAngleX": 20 }
      },
      "expressions": {
        "smile": { "ParamEyeLSmile": 1, "ParamMouthForm": 1 },
        "sad": "SadExpression"
      }
    }
  }
}
```

| プロパティ | 説明 |
|---|---|
| `model` | .model3.json ファイルのパス |
| `displayRatio` | 表示比率。1.0=全身（デフォルト）、0.3=バストアップ。テクスチャサイズが異なるモデルでは同じ値でも結果が変わるので注意 |
| `directions` | 向き名 → Live2Dパラメータ値のマッピング |
| `expressions` | 表情名 → SDK表情名（文字列）またはパラメータ値（オブジェクト） |

**VRM**（呼吸・まばたき・視線・文字に合わせた口・揺れものが自動で動きます）:
```json
{
  "type": "vrm",
  "camera": "talk",
  "characters": {
    "mychar": { "model": "characters/mychar/mychar.vrm" }
  }
}
```

`camera` は `talk`（既定）・`bust`・`face`・`full`・`wide` から選べます。

子ごとに `"usualPose"` を書くと、ふだんのポーズが変わります。`behind`（手を後ろに）・`hip`（腰に手）・`cheek`（頬に手）・`think`（考える）から選べます。書かなければ、腕を下ろして立ちます。台詞ごとのポーズは、台本に書きます（下の「トークを書く」）。

**窓のふるまい**（どのステージでも使えます。書かなければ、どれも無し）:

| プロパティ | 説明 |
|---|---|
| `standFirst` | `true` で、窓が開いた時に、最初に出てくる子がもう立っている |
| `newestOnTop` | `true` で、吹き出しが重なった時、あとから喋った方が手前に来る |
| `onlyCast` | `true` で、場面が替わる時、次の場面に出番の無い子は帰る |
| `waiting` | 支度の間、窓を閉めておく絵。`"mist"`（曇り硝子）・`"shoji"`（障子）・`false`。VRM の既定は `"mist"`、ほかは無し |
| `waitingFace` | 曇り硝子の角から顔を出す子の絵（ワールドフォルダからの相対パス） |
| `talks` | 台本の文字ファイルの一覧（例 `["talks/talks.txt"]`）。書くと、窓がその場で読む。公開した後も、文字を書き足すだけで言葉が増える |

### 3. キャラ素材を配置

`worlds/myworld/characters/` にキャラ素材を配置します。

### 4. トークを書く

簡易トーク記法で日本語のままトークを書き、`talks/` に配置します。Viteプラグインが自動でJSONに変換するため、手動変換は不要です。

```
【朝】
中：キャラA：右向き：笑顔：おはよう！
待機：2000
右：キャラB：左向き：通常：……おはよう。
```

VRM の子は、向きの後ろに「・」でポーズを足せます。

```
中：キャラA：左向き・腰に手：笑顔：さあ、始めよう。
中：キャラA：普段：通常：……の前に、お茶にしようか。
```

選べるのは「手を振る・腰に手・手を後ろに・頬に手・考える・手を下ろす・口に手・咳払い・指先を合わせる・首傾げ・拍手」です。次に書くまで続き、「普段」か場面の終わりで、その子のふだんのポーズに戻ります。向きを変えないなら、ポーズだけでも書けます。立ち絵や Live2D の子の台本に書いても、ポーズだけが無視され、台詞はそのまま流れます。

向きの名前は、`define.txt` の【向き定義】に書いた物だけが使えます。VRM の子を正面に向けるなら、`正面: center` を足してください。

`tools/converter.html`（トーク確認ツール）で書式エラーのチェックができます。

### 5. デフォルトワールドを変更

`src/main.js` の `'example'` を自分のワールド名に変更します。

```js
const world = new URLSearchParams(location.search).get('world') || 'myworld';
```

### 6. デプロイ

Vercel にリポジトリを接続すれば自動デプロイされます。

## ワールド切り替え

URLパラメータでワールドを切り替えられます。

```
https://your-site.vercel.app/?world=myworld
```

## ワールド別PWA

`world.json` にオプショナルフィールドを追加すると、ワールドごとに独立したPWAとして登録できます。

```json
{
  "name": "サンプルワールド",
  "shortName": "サンプル",
  "icon": "icon.png",
  "themeColor": "#1a1a2e",
  "type": "png",
  "characters": { ... }
}
```

| プロパティ | 説明 | 未指定時 |
|---|---|---|
| `name` | PWAインストール時の表示名 | ワールドフォルダ名 |
| `shortName` | ホーム画面アイコン下の名前 | `name` の先頭10文字 |
| `icon` | アイコン画像（ワールドフォルダからの相対パス、512x512推奨） | デフォルトアイコン |
| `themeColor` | ステータスバーの色 | `#0a0a1a` |

Viteプラグインがビルド時に `manifest-{ワールド名}.json` を自動生成します。

## 額縁（フレーム）

正方形のキャンバスに「窓」として表示され、その周囲に額縁を配置できます。

```json
{
  "frame": {
    "image": "frame.png",
    "tile": "tile.png",
    "tileColor": "#3a3a3a"
  }
}
```

| プロパティ | 説明 |
|---|---|
| `frame.image` | 額縁画像（中央が透過のPNG）。キャンバスの上に重なる。吹き出しは、透けている所を測って、縁に隠れないように置く（縁とみなすのは、端から2割まで） |
| `frame.tile` | 額縁の外を埋めるタイル画像（リピート表示） |
| `frame.tileColor` | タイルの下地色 |

`frame` を省略すると、デフォルトの単色枠で表示されます。

## 外部サイトへの埋め込み

iframe で埋め込めます。正方形キャンバスなので `aspect-ratio: 1` を指定するだけです。

```html
<iframe src="https://your-site.vercel.app/?world=myworld"
  style="width: 100%; max-width: 500px; aspect-ratio: 1; border: none;"
  loading="lazy"
></iframe>
```

## ディレクトリ構成

```
kitsune-window/
├── public/
│   ├── characters/          ← 共有キャラプール（sharedCharacters: true で有効化）
│   └── worlds/
│       ├── example/         ← 最小構成のサンプル（コピーして使う。作る頁の「見本の三人」もこれ）
│       └── example-advanced/← 全機能デモ（向き別・瞬き・口パク・屋内背景）
│           ├── world.json
│           ├── bg.png          ← 背景画像（任意）
│           ├── frame.png       ← 額縁画像（任意）
│           ├── tile.png        ← タイル背景（任意）
│           ├── characters/
│           ├── talks/          ← トーク（テキスト）
│           └── scenario/       ← 自動生成
├── mise/                    ← 窓屋さんの店先
├── madoya/                  ← 窓屋さんの作る頁（window/ は、書き出す窓の入口）
├── src/
│   ├── engine/              ← エンジン本体（触らなくてOK）
│   ├── main.js              ← メインエントリポイント
│   └── style.css
└── tools/
    ├── converter.html       ← トーク確認ツール（書式エラーチェック）
    └── png-define.html      ← PNGキャラ定義ツール（GUI）
```

## 背景

`world.json` の `background` プロパティで背景をカスタマイズできます。

| プロパティ | 説明 |
|---|---|
| `background.image` | 背景画像ファイル（ワールドフォルダからの相対パス） |
| `background.color` | 背景色。画像読み込み前のフォールバックとしても機能します |
| `background.mode` | `"outdoor"`（デフォルト）または `"indoor"` |

- `background` を省略 → 従来通り時間帯グラデーションのみ
- `color` のみ指定 → グラデーションなしの単色背景

### 野外モード（デフォルト）

背景画像の上に時間帯の半透明グラデーションが重なります。風景写真やイラストに時間の移ろいを加えるのに向いています。

### 屋内モード

```json
{
  "background": {
    "image": "room.png",
    "mode": "indoor"
  }
}
```

室内の背景画像（透過PNG）を下に置き、透明部分から時間帯グラデーション（空）が透けて見えます。窓のある部屋など、屋内の世界観に向いています。

## トリガー（時間帯）

トークは時間帯に応じて自動選択されます。

| トリガー名 | 時間帯 |
|---|---|
| `deep_night` | 0:00 - 4:59 |
| `morning` | 5:00 - 9:59 |
| `noon` | 10:00 - 13:59 |
| `afternoon` | 14:00 - 17:59 |
| `evening` | 18:00 - 21:59 |
| `night` | 22:00 - 23:59 |
| `sunrise` | 空が朝焼けの間（台本では【朝焼け】）。日の出の1時間前から45分後まで、季節で動く |
| `sunset` | 空が夕焼けの間（台本では【夕焼け】）。日の入りの45分前から1時間後まで、季節で動く |
| `any` | いつでも（条件なし） |

特定日（`7/7`）・月（`7月`）・曜日（`土曜日`）との組み合わせも可能です。

空の色は、季節の日の出と日の入りに合わせて動きます。朝の色は日の出の1時間前から3時間後まで、夕焼けは日の入りの45分前から1時間後までです（日本のまん中あたりの空として数えます。見る人の居場所は尋ねません）。

`?timeslot=morning` のようにURLパラメータを付けると、空の色を固定できます（背景の見え方の確認に便利です）。流れるトークは、`?talk=morning_001` のように番号で固定できます。

## ライセンス

プログラムは MIT です。

次の絵は MIT に含まれません。

- **店主の狐さん**（`public/waiting-fox.png`）と、**職人のAIさん**（`madoya/shokunin.js` の絵）— 窓屋さんと、そこから書き出した窓の一部としてだけ使えます。絵だけを取り出して、ほかの物に使わないでください
- **『絡繰異聞』の三人**（`public/worlds/example-advanced/characters/`）— 動きの見本です。使い回しはできません

自分の窓を作る時は、`example` の三人（アリス・ボブ・キャロル）から始めてください。

## 謝辞

「狐の窓」は[伺か](https://ja.wikipedia.org/wiki/%E4%BC%BA%E3%81%8B)（デスクトップマスコット）の思想に影響を受けています。
