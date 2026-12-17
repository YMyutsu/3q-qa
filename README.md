# みんなのQ&A

C21と同じ Express、EJS、Prisma、PostgreSQL を使います。発展課題A〜Gを実装しています。閲覧と検索は自由で、投稿にはログインが必要です。公開テストには架空の名前と内容を使ってください。

## 手元で起動

Node.js 22 と、作成済みの空の PostgreSQL データベースを用意します。C21 のブログ用DBとは分けてください。QA フォルダで次を実行します。

    cp .env.example .env

.env の DATABASE_URL を新しいDBの接続文字列に書き換えて保存します。SESSION_SECRET には node -p "require('crypto').randomBytes(48).toString('hex')" で生成した値を設定します。次に以下を実行します。

    npm ci --include=dev
    npm run build
    npm run deploy
    npm start

http://localhost:3000/ を開きます。build は Prisma Client を生成し、deploy はDBにテーブルを作ります。deploy コマンドだけではサイトは公開されません。

## Vercel での公開

GitHub のリポジトリを Vercel にインポートし、Neon の PostgreSQL を接続します。DATABASE_URL に公開用の接続文字列、SESSION_SECRET にローカルと異なるランダムな値を設定します。環境変数を変更したら再デプロイします。秘密情報やローカルの .env はコミットしません。

api/index.js が Express アプリを読み込み、vercel.json で EJS テンプレートを含めます。ビルド時に Prisma Client を生成し、未適用のマイグレーションを適用します。プレビューには本番とは別のデータベースを使用してください。

## コードの読み方

- app.js の express.urlencoded がフォームを読み取り、routes/index.js の req.body から各項目を取得できます。
- 登録は views/form.ejs → POST /questions → questionData で入力確認 → prisma.question.create です。
- 更新は POST /questions/:id/edit です。router.param で URL の id を数値に変換し、update の where で対象を指定します。
- 削除は views/detail.ejs の確認後、POST /questions/:id/delete で delete を呼びます。prisma/schema.prisma の Answer.question に指定した onDelete: Cascade により関連回答も削除されます。

## 発展課題Aの確認方法

既存の環境では .env を維持し、npm run build、npm run deploy、npm start の順で実行します。ローカルでは通常モード、本番では HTTPS と NODE_ENV=production を使います。

1. 画面上部の「新規登録」でユーザー名と8〜128文字のパスワードを入力するとログインします。
2. 再読み込みしても名前が表示され、質問・回答にはその名前が使われます。投稿者はセッションのユーザーIDで識別します。
3. ログアウトして、登録した名前とパスワードで再ログインします。

routes/auth.js で Node.js の scrypt と個別のソルトを使い、User.passwordHash に保存します。
授業 #14 に合わせて app.js で express-session を有効化します。routes/auth.js ではログイン時に req.session.userId と req.session.username に保存し、ログアウト時は req.session.destroy() を呼びます。Cookie は express-session が connect.sid という名前で発行し、有効期限は1時間です。授業例からの変更点は、未ログインの空セッションを保存しないこと、秘密鍵を環境変数から取得すること、session-store.js で既存の PostgreSQL に保存することです。保存対象はユーザーIDと期限で、ユーザー名は User テーブルから復元します。

## 発展課題Bの確認方法

別のブラウザかプライベートウィンドウで別のアカウントにログインします。1人目が質問し、2人目が回答します。質問の編集と削除は1人目に、回答の削除は2人目にだけ表示されます。質問を削除すると関連回答も削除されます。

views/detail.ejs はボタンの表示を切り替えます。routes/index.js は req.session.userId と投稿の userId を比較し、他人の操作を403で拒否します。DB更新・削除の条件にも userId を含めます。003_owners 適用前の投稿は所有者を判定できないため、閲覧は可能ですが編集・削除はできません。

## 発展課題Cの確認方法

質問に回答を2件以上投稿し、質問者として2件目をベストアンサーに選びます。ログアウトして同じ質問を開いても、選んだ回答に星印が付き、先頭に表示されます。質問者以外には選択ボタンは表示されません。

routes/index.js で質問者と回答の所属を確認し、Question.bestAnswerId を更新します。詳細画面では選んだ回答だけを先頭へ移し、views/detail.ejs の for 文で全件表示します。選び直すと以前の選択を置き換えます。回答者が選択済みの回答を削除した場合は、外部キーの onDelete: SetNull により未選択に戻ります。

## 発展課題Dの確認方法

ログインして回答の「♡ いいね」を押すと件数が増え、「♥ いいねを取り消す」で元に戻ります。ログアウト後も件数が表示されます。自分の回答にも押せます。

AnswerLike の1行が1件のいいねです。回答IDとユーザーIDを組み合わせた主キーで重複を防ぎ、Prisma の _count で件数を取得します。取り消しでは req.session.userId と回答IDの両方が一致する行だけを削除します。

## 発展課題Gの確認方法

質問の初期状態は未解決です。質問者として詳細画面を開き「解決済みにする」を押すと、一覧と詳細の表示が変わります。「未解決に戻す」で元に戻せます。ベストアンサーの選択とは独立しています。

Question.isResolved は Boolean 型です。routes/index.js で質問者本人か確認し、フォームの文字列を真偽値に変換して保存します。更新後はサーバーを再起動してから確認してください。

## 発展課題Eの確認方法

一覧でキーワードとカテゴリを指定し、「未解決」「解決済み」「すべて」を切り替えます。並び替えで「回答数が多い順」を選ぶと、同じ回答数の質問は新着順に並びます。「条件をクリア」で初期表示に戻ります。

views/index.ejs のGETフォームで指定した条件を routes/index.js の req.query から取得します。解決状態を where.isResolved に設定し、回答数順の場合だけ orderBy の先頭に answers の _count を追加します。削除された回答は集計されません。

## 発展課題Fの確認方法

質問を投稿してログアウトし、別のアカウントでその質問に回答します。質問者で再ログインするとヘッダーに未読件数が表示されます。「通知」から「回答を見る」を押すと既読になり、その回答へ移動します。通知一覧から個別の既読・未読の変更と一括既読もできます。未読件数は画面の移動や再読み込みで更新されます。

routes/index.js で回答と Notification を同時に保存します。自分の回答と導入前の回答は通知対象外です。通知の取得・変更はセッションのユーザーIDで制限します。回答や質問を削除すると対応する通知も消えます。
