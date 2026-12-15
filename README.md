# ミニドライブゲーム Pillowfort版 (Mini Drive Game)

Google Labs の AI ゲーム制作ツール **Pillowfort** を使用して制作した、河川清掃船をテーマにしたブラウザゲームです。

- [GitHubページ](https://naniwacg.github.io/minidrive-3d-game-google-pillowfort/)

## 🚢 概要 (Overview)

- ハンドルを左右に操作してゴールを目指します。
- ドライブ中に天候がランダム選択されます。
- 道路をはみ出すと自動車はダメージを受けて耐久値が下がります。耐久値が0になるとゲームオーバーです。
- ターボボタンを使用すると燃料を消費してダッシュすることができます。

## 🎮 遊び方・操作方法 (How to Play)
- **移動（左右移動のみ）**: `A` `D` または `矢印キー (← →)` または `マウス左ボタンドラッグ`

## 📁 ディレクトリ構成 (Project Structure)
Google Pillowfort のエクスポート機能により書き出されたプロジェクトファイルで構成されています。
```text
minidrive-3d-game-google-pillowfort/
├── assets/       # 画像・音声などのゲーム内アセット
├── dist/         # ビルド済みファイル
├── pillowfort/   # Google Pillowfort 関連のメタデータ・設定ファイル
├── scripts/      # ビルドや補助用のスクリプト
├── src/          # ゲームのソースコード
├── index.html    # エントリーポイントとなる HTML ファイル
└── LICENSES.txt  # ライセンス表記
```

## 🛠️ 制作ツール (Built With)
- [Google Pillowfort](https://labs.google.com/pillowfort/about) (Google Labs)
