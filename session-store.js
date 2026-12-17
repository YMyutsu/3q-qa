// express-session の保存先を既存の PostgreSQL の Session テーブルにする。
// 保存対象はこのアプリで使うユーザーIDと期限。名前は User から読み直す。
const session = require('express-session');
const crypto = require('node:crypto');
const prisma = require('./db');

function key(sid) {
  return { tokenHash: crypto.createHash('sha256').update(sid).digest('hex') };
}

class SessionStore extends session.Store {
  constructor(cookie) {
    super();
    this.cookie = cookie;
  }

  get(sid, done) {
    prisma.session.findUnique({
      where: key(sid),
      include: { user: { select: { username: true } } }
    }).then(row => {
      if (!row || row.expiresAt <= new Date()) return done(null, null);
      done(null, {
        userId: row.userId,
        username: row.user.username,
        cookie: { ...this.cookie, expires: row.expiresAt, originalMaxAge: this.cookie.maxAge }
      });
    }, done);
  }

  set(sid, data, done) {
    const where = key(sid);
    const values = { userId: data.userId, expiresAt: data.cookie.expires };
    prisma.$transaction([
      prisma.session.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
      prisma.session.upsert({ where, create: { ...where, ...values }, update: values })
    ]).then(() => done(), done);
  }

  destroy(sid, done) {
    prisma.session.deleteMany({ where: key(sid) }).then(() => done(), done);
  }
}

module.exports = SessionStore;
