var createError = require('http-errors');
var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var session = require('express-session');
var SessionStore = require('./session-store');
var logger = require('morgan');

// 各URLの処理を担当するルーターを読み込む
var indexRouter = require('./routes/index');

var app = express();

//EJSの設定
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

app.use(logger('dev'));
// JSON形式のリクエスト本文を解析
app.use(express.json());
// 新規登録フォームから送信されたデータを解析し、req.bodyに格納
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

// 授業 #14：セッションの設定。署名用の秘密鍵は .env に保存する
if (!process.env.SESSION_SECRET) throw new Error('SESSION_SECRET を設定してください');
var session_opt = {
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false, // ログイン前の空のセッションは保存しない
  cookie: {
    maxAge: 1000 * 60 * 60, // 1時間
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production'
  }
};
if (process.env.VERCEL === '1' || process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
session_opt.store = new SessionStore(session_opt.cookie);
app.use(session(session_opt));

// URLに応じて処理を担当するルーターに振り分ける
app.use('/', require('./routes/auth'));
app.use('/', indexRouter);

// catch 404 and forward to error handler
app.use(function(req, res, next) {
  next(createError(404));
});

app.use(function(err, req, res, next) {
  const missing = ['P2025', 'P2003'].includes(err.code);
  const status = missing ? 404 : err.status || 500;
  if (status >= 500) console.error(err.code || err.name);
  const message = status === 404 ? '質問・回答またはページが見つかりません。'
    : status === 400 ? '入力内容を確認してください。空欄や文字数の上限にご注意ください。'
    : '処理に失敗しました。時間をおいて再度お試しください。';
  res.status(status).render('error', { message });
});

module.exports = app;
