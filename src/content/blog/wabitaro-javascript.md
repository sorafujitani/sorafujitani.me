---
title: "わび,JavaScript,とりあえず"
description: "JavaScriptの背景・実行環境・パッケージ管理・モジュール・ビルドについてのメモ"
pubDate: 2026-11-05
tags: [javascript]
draft: false
---

- javascriptはなぜ必要か
  - <https://inzkyk.xyz/js_20_years/introduction/>
  - HTMLでは、ページの構造や基本的な操作を指定できる
    - 一方、「入力金額に税率をかける」「複数の入力を組み合わせて判定する」といった処理はHTMLだけでは書けない。
    - 入力をサーバーに送って計算・判定させる方法はあるが、そのたびに通信の待ち時間が発生する。
    - ブラウザ内で処理できれば、入力に応じてその場で結果を表示できる。ページ独自の処理を、ブラウザ内で実行したいという需要があった
    - JavaScriptは、ページ制作者がHTMLに短いコードを組み込み、表示やユーザー操作への反応を手軽に記述するために開発された。
  - Javaとは別に、簡単な処理を書きやすい言語が求められた
    - 当時のNetscapeでは、Javaをブラウザに組み込む計画も進んでいた。
    - ただし、Javaは簡単な処理にもクラスや型宣言などが必要で、ページ制作者が数行の処理を書く用途には負担が大きかった。
    - そこで、Javaを補完する、手軽に使えるスクリプト言語としてJavaScriptが作られた。
    - Javaを代替するスクリプト言語なので、JavaScript（知らんけど）
  - ブラウザがJavaScriptを実行できるのは、実行エンジンを備えているから
    - 例えばChromeには、JavaScriptを実行するV8が組み込まれている。

- Netscapeは、初期のWebブラウザを開発していた会社
  - Netscape Communicationsという会社で、代表的な製品がWebブラウザの「Netscape Navigator」。
  - JavaScriptは1995年、この会社のBrendan Eichによって、ブラウザに組み込む言語として開発された。
  - つまり、現在の「Googleが開発するChrome」に対して、当時は「Netscapeが開発するNetscape Navigator」があり、その開発の中でJavaScriptが生まれた。

---

- V8
  - jsの実行エンジン（パースからバイナリ生成までしたり、メモリ管理したり、GCとかも、jsの実行全般を担当できる）
  - V8によって、jsコード → AST → byte code → binary までの変換がされてCPU実行される
- JSはインタプリタ言語である
  - インタプリタ言語
    - 実行時にソースコードやバイトコードを読み取ってバイナリに変換しながら実行する
    - JS, Ruby, Pythonとか
    - 実行時にコストがかかる
  - コンパイラ言語
    - 実行前にコード全体をバイナリに一括変換し、生成したバイナリを実行する
    - Go, Rustとか
    - 事前コンパイル時に型検査などが可能である、実行時のコストが低いので実行時間が短くなりやすい

---

- EcmaScript
  - <https://262.ecma-international.org/16.0/index.html?_gl=1*1nb9jda*_ga*MTc5NzU1MjA2OS4xNzkzNzE1NjY3*_ga_TDCK4DWEPP*czE3OTM3MTU2NjYkbzEkZzAkdDE3OTM3MTU2NjYkajYwJGwwJGgw>
  - 公式な、JavaScript言語の仕様書
  - JavaScript言語に実装されているものだけが仕様化されている
    - Node.jsとかReactとか、JS言語以外の場所で実装されているものはこれとは関係ない
  - jsの仕様提案などは、Ecma Internationalが運営するTC36で管理されている
    - <https://tc39.es/>

- Node.js
  - JavaScriptで利用するHTTPサーバ機能やファイル操作などの実装
    - JavaScript言語本体の実装にnode:httpみたいなサーバとしての機能とかはない、なのでNode.jsはjavascriptのサーバサイド実行環境とか言われたりする
  - V8で実行される
  - Node.jsに、より抽象化されたHTTPサーバやミドルウェアなどの機能を入れたのがExpressとか
  - さらにDIコンテナなどを入れて分厚いframeworkになっているのがNestJSとか

---

- jsはシングルスレッドでリクエストを処理する
  - プロセスは実行中のプログラムの単位、スレッドはその中で処理を実行する単位
    - カウンターのボタン連打時にリクエストを平行に捌けると、どちらも0の状態でカウントしてしまうなど、ブラウザ実行ではリクエストを直列に実行する必要があった
    - スレッド間のデータ競合の問題を、そもそも並列にしないことで解決している
      - その分複数スレッドを使った高速な処理は得意ではない（Goとかが得意なやつ）
  - 素朴なシングルスレッドだと、ネットワーク通信などの時間のかかるI/Oでスレッド全体がブロックされる
  - そこで、jsにはノンブロッキングI/O、非同期処理の仕組みがある

- jsのノンブロッキングI/O
  - 詳しくはこれ <https://jsprimer.net/basic/async/>

---

- js/tsのpackage management
  - package manager
    - 他人が公開したコードをインストールして、まとめて管理するもの
  - jsのpackage managerとして、packageの公開先と、管理をまとめたのがnpm
    - npm registoryにpackageを公開
    - npm cliでインストールや依存管理
      - プロジェクトが何を必要とするか（依存関係）は、package.jsonで管理される
    - yarnは、npm cliを高速化、最適化したpackage manager
    - pnpmは特殊
      - npmは、インストールしたpackageのコードをプロジェクト毎に配置する
      - pnpmは、そのマシン内にあるプロジェクトでインストールされたpackageを共通化する仕組みがある
        - 二重管理を防げてデータ量にやさしい
        - <https://pnpm.io/ja/motivation>
  - lookfile
    - package.jsonでは `"^1.2.0"` のような、Semantic Versioning の範囲指定ができる機能がある。キャレットだとpatch versionが0\~9の間でインストールされる。`"~1.2.0"`だとminor versionが0\~9まででインストールされる。
    - セキュリティアップデートなどを勝手に取り込んでくれたりするので便利だが、開発者間のPCやCIでversionが揺れると困る。
    - そこで、依存バージョンやそれらがされに依存するpackageのバージョンを固定する仕組みが lookfile というもの
    - package.jsonで完全に固定するだけだと、明示的にインストールするpackageがさらに依存しているツールまでversion固定できないため、lookfileが必要
    - package-look.json, yarn.look, pnpm-look.json など
    - 依存バージョンが厳密に記述され、PCやCI間でversionがずれないようにしてくれる

---

- js module system
  - ファイル毎にコードを分けて、公開したり使ったりする仕組みのこと
  - EcmaScript Module（esm）
    - exportで公開, importで使用できるようにする
    - 新しい仕様で、こっちを使う
  - CommonJs（cjs）
    - module.exportsで公開, requireで使用できるようにする
  - 何が違うか
    - esmは、実行前にコードの依存関係を把握できる
      - ので、参照されていないオブジェクトをbuild成果物から除いたり、強い最適化をしやすい
    - requireは関数であり、実行時に評価されるので実行前に参照されているかなどを判定できない

---

- js buildの流れ
  - 基本的には、コードをASTに変換して型情報などを削ったjsに変換し、さらに不要コードの削除やbundle size削減のための最適化などを行う
  - これ読んで <https://qiita.com/JinA293/items/6b60456fa9cceba1341f>
  - トランスパイル
    - 高級言語から高級言語への変換
    - jsはesmとcjsやEcmaScriptの対応バージョンなど、実行時には古いバージョンで動く必要がある。古いバージョンしかサポートしていないブラウザでも動作できるようにするため
    - jsの最新構文を、古い構文に変換したりする
      - const, letをvarにしたり、アロー関数を通常の関数にしたり、importをrequireにしたり
  - バンドル
    - インストールしたりmodule分割したコードを、配信用の1つのファイルにまとめる
  - Tree shaking
    - 参照がないなど、不要なjsコードを削除する。cjsからesmにすることでこれがやりやすくなる
  - Minify
    - 変数名を短くしたり空白やインデントの除去などで、コードを小さくする
      - generatePassword関数を、aという関数にしたり、人間がわかる必要はない
- なぜここまでしてjsを小さくする必要があるのか
  - Webブラウザは、jsをユーザーの端末にダウンロードして実行する。通信や端末で処理するコストから、受信するjsはなるべく小さい方がうれしい。

---

- jsはプリミティブとオブジェクトの組み合わせ
  - この辺はjs primer読んで
    - <https://jsprimer.net/basic/introduction/>
