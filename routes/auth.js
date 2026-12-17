const router = require('express').Router();
const crypto = require('node:crypto');
const scrypt = require('node:util').promisify(crypto.scrypt);
const prisma = require('../db');

// パスワードごとにランダムなソルトを使う
async function derive(password, salt) {
  return scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
}

router.use(async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.locals.currentUser = null;
  if (req.method === 'POST' && req.get('Sec-Fetch-Site') === 'cross-site') {
    return res.status(403).send('サイト内のフォームから送信してください。');
  }
  // 授業 #14：セッションからログイン中のユーザーを取得
  if (req.session.userId) {
    if (req.method === 'GET') {
      res.locals.unreadCount = await prisma.notification.count({
        where: { userId: req.session.userId, isRead: false }
      });
    }
    res.locals.currentUser = { id: req.session.userId, username: req.session.username };
  }
  next();
});

router.get(['/register', '/login'], (req, res) => {
  if (res.locals.currentUser) return res.redirect('/');
  res.render('auth', { register: req.path === '/register', username: '', error: '' });
});

router.post(['/register', '/login'], async (req, res, next) => {
  if (res.locals.currentUser) return res.redirect('/');
  const register = req.path === '/register';
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = req.body?.password;
  function fail(error) {
    return res.status(400).render('auth', { register, username, error });
  }
  if (!username || username.length > 40 || username.includes('\0')) return fail('ユーザー名は1〜40文字で入力してください。');
  if (typeof password !== 'string' || password.length < 8 || password.length > 128 || !password.trim()) {
    return fail('パスワードは8〜128文字で入力してください。');
  }

  let user;
  if (register) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = await derive(password, salt);
    try {
      user = await prisma.user.create({ data: { username, passwordHash: salt + ':' + hash.toString('hex') } });
    } catch (err) {
      if (err.code === 'P2002') return fail('このユーザー名はすでに使われています。');
      throw err;
    }
  } else {
    user = await prisma.user.findUnique({ where: { username } });
    const [salt, stored] = user ? user.passwordHash.split(':') : [crypto.randomBytes(16).toString('hex')];
    const hash = await derive(password, salt);
    if (!user || !crypto.timingSafeEqual(hash, Buffer.from(stored, 'hex'))) {
      return fail('ユーザー名またはパスワードが違います。');
    }
  }

  // ログイン時にIDを新しくしてから、授業と同じ req.session に保存
  req.session.regenerate(function(err) {
    if (err) return next(err);
    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.save(function(err) {
      if (err) return next(err);
      res.redirect('/');
    });
  });
});

router.post('/logout', function(req, res, next) {
  req.session.destroy(function(err) {
    if (err) return next(err);
    res.clearCookie('connect.sid');
    res.redirect('/');
  });
});

module.exports = router;
