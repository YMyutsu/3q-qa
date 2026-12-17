const router = require('express').Router();
const prisma = require("../db");
const categories = ['授業', '課外活動', 'その他'];

router.use((req, res, next) => {
  res.locals.categories = categories;
  res.locals.date = time => time.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
  next();
});

// フォームの前後の空白を取り除き、サーバーでも必須項目を確認する
function field(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw require('http-errors')(400);
  }
  return value.trim();
}

function questionData(body) {
  const category = field(body.category, 10);
  if (!categories.includes(category)) throw require('http-errors')(400);
  return { title: field(body.title, 100), content: field(body.content, 3000), category };
}

// 一覧と検索は同じ画面を使い、検索条件をURLに残す
router.get(['/', '/search'], async (req, res) => {
  const keyword = String(req.query.keyword || '').trim().slice(0, 100);
  const category = categories.includes(req.query.category) ? req.query.category : '';
  const status = ['solved', 'unsolved'].includes(req.query.status) ? req.query.status : 'all';
  const sort = req.query.sort === 'answers' ? 'answers' : 'newest';
  const where = {};
  // 発展課題E：「すべて」のときは解決状態を条件に加えない
  if (status === 'unsolved') where.isResolved = false;
  if (status === 'solved') where.isResolved = true;
  if (category) where.category = category;
  if (keyword) {
    const match = { contains: keyword.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' };
    where.OR = [{ title: match }, { content: match }];
  }
  // 回答件数が同じ場合は新着順。削除済みの回答は集計されない
  const orderBy = [{ createdAt: 'desc' }, { id: 'desc' }];
  if (sort === 'answers') {
    orderBy.unshift({ answers: { _count: 'desc' } });
  }
  const questions = await prisma.question.findMany({
    where, orderBy,
    include: { _count: { select: { answers: true } } }
  });
  res.render('index', { questions, keyword, category, status, sort });
});

// 発展課題B：ログイン中のユーザーだけが投稿できる
function requireLogin(req, res, next) {
  if (!req.session.userId) {
    if (req.method === 'GET') return res.redirect('/login');
    return res.status(401).render('error', { message: 'ログインしてください。' });
  }
  next();
}

// 編集画面、更新、削除で同じ本人確認を行う
async function questionOwner(req, res, next) {
  const q = await prisma.question.findUniqueOrThrow({ where: { id: req.questionId } });
  if (q.userId !== req.session.userId) {
    return res.status(403).render('error', { message: 'この操作は質問者本人だけが行えます。' });
  }
  req.question = q;
  next();
}

router.get('/new', requireLogin, (req, res) => res.render('form', { q: {} }));

// 登録：フォームから受け取った値を保存し、採番されたIDで詳細を開く
router.post('/questions', requireLogin, async (req, res) => {
  const data = questionData(req.body || {});
  data.author = req.session.username;
  data.userId = req.session.userId;
  const q = await prisma.question.create({ data });
  res.redirect('/questions/' + q.id);
});

// URLのIDが正の整数であることを確認
router.param('id', (req, res, next, value) => {
  if (!/^[1-9]\d*$/.test(value) || Number(value) > 2147483647) return next('route');
  req.questionId = Number(value);
  next();
});

router.get('/questions/:id', async (req, res) => {
  const q = await prisma.question.findUniqueOrThrow({
    where: { id: req.questionId },
    include: {
      answers: {
        orderBy: { id: 'asc' },
        include: {
          // 全員のいいね件数と、自分が押したかどうかを別々に取得
          _count: { select: { likes: true } },
          likes: req.session.userId
            ? { where: { userId: req.session.userId }, select: { userId: true } }
            : false
        }
      }
    }
  });
  // ベストアンサーだけを先頭に移し、他の回答は投稿順のままにする
  const index = q.answers.findIndex(a => a.id === q.bestAnswerId);
  if (index > 0) {
    const [best] = q.answers.splice(index, 1);
    q.answers.unshift(best);
  }
  res.render('detail', { q });
});

// 発展課題C：質問者だけが、この質問への回答から1件選べる
router.post('/questions/:id/answers/:answerId/best', requireLogin, questionOwner, async (req, res) => {
  const answerId = Number(req.params.answerId);
  if (!Number.isInteger(answerId) || answerId < 1 || answerId > 2147483647) {
    throw require('http-errors')(404);
  }

  // 回答IDだけでなく質問IDも照合し、別の質問の回答を指定できないようにする
  await prisma.answer.findUniqueOrThrow({
    where: { id: answerId, questionId: req.questionId },
    select: { id: true }
  });
  await prisma.question.update({
    where: { id: req.questionId, userId: req.session.userId },
    data: { bestAnswerId: answerId }
  });
  res.redirect('/questions/' + req.questionId + '#answers');
});

// 発展課題G：ログイン中の質問者だけが解決状態を変更できる
router.post('/questions/:id/status', requireLogin, questionOwner, async (req, res) => {
  const value = req.body?.isResolved;
  if (value !== 'true' && value !== 'false') {
    throw require('http-errors')(400);
  }

  // フォームから届く文字列を Boolean に変換して保存する
  await prisma.question.update({
    where: { id: req.questionId, userId: req.session.userId },
    data: { isResolved: value === 'true' }
  });
  res.redirect('/questions/' + req.questionId);
});

router.get('/questions/:id/edit', requireLogin, questionOwner, (req, res) => {
  res.render('form', { q: req.question });
});

// 更新：投稿者名は変更せず、指定した質問の3項目だけを書き換える
router.post('/questions/:id/edit', requireLogin, questionOwner, async (req, res) => {
  await prisma.question.update({
    where: { id: req.questionId, userId: req.session.userId }, data: questionData(req.body || {})
  });
  res.redirect('/questions/' + req.questionId);
});

// 削除：関連する回答はDBの onDelete: Cascade で同時に削除される
router.post('/questions/:id/delete', requireLogin, questionOwner, async (req, res) => {
  await prisma.question.delete({ where: { id: req.questionId, userId: req.session.userId } });
  res.redirect('/');
});

router.post('/questions/:id/answers', requireLogin, async (req, res) => {
  const author = req.session.username;
  const userId = req.session.userId;
  const content = field(req.body?.content, 3000);
  // 回答と通知を一緒に保存する。自分の質問への回答は通知しない
  await prisma.$transaction(async tx => {
    const answer = await tx.answer.create({
      data: { userId, author, content, questionId: req.questionId },
      select: { id: true, question: { select: { userId: true } } }
    });
    const ownerId = answer.question.userId;
    if (ownerId && ownerId !== userId) {
      await tx.notification.create({ data: { answerId: answer.id, userId: ownerId } });
    }
  });
  res.redirect('/questions/' + req.questionId);
});

router.post('/questions/:id/answers/:answerId/delete', requireLogin, async (req, res) => {
  const id = Number(req.params.answerId);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw require('http-errors')(404);
  const answer = await prisma.answer.findUniqueOrThrow({ where: { id, questionId: req.questionId } });
  if (answer.userId !== req.session.userId) {
    return res.status(403).render('error', { message: 'この回答を削除できるのは回答者本人だけです。' });
  }
  await prisma.answer.delete({ where: { id, questionId: req.questionId, userId: req.session.userId } });
  res.redirect('/questions/' + req.questionId);
});

// 発展課題D：送信された操作を実行する。連打されても同じ結果になる
router.post('/questions/:id/answers/:answerId/like', requireLogin, async (req, res) => {
  const answerId = Number(req.params.answerId);
  if (!Number.isInteger(answerId) || answerId < 1 || answerId > 2147483647) {
    throw require('http-errors')(404);
  }
  await prisma.answer.findUniqueOrThrow({
    where: { id: answerId, questionId: req.questionId },
    select: { id: true }
  });

  // ユーザーIDにはログイン中の本人のIDだけを使う
  const data = { answerId, userId: req.session.userId };
  if (req.body?.action === 'like') {
    await prisma.answerLike.createMany({ data: [data], skipDuplicates: true });
  } else if (req.body?.action === 'unlike') {
    await prisma.answerLike.deleteMany({ where: data });
  } else {
    throw require('http-errors')(400);
  }
  res.redirect('/questions/' + req.questionId + '#answer-' + answerId);
});

// 発展課題F：ログイン中の本人に届いた通知だけを新しい順に表示
router.get('/notifications', requireLogin, async (req, res) => {
  const notifications = await prisma.notification.findMany({
    where: { userId: req.session.userId },
    orderBy: { answerId: 'desc' },
    include: { answer: { include: { question: { select: { title: true } } } } }
  });
  res.render('notifications', { notifications });
});

router.post('/notifications/read-all', requireLogin, async (req, res) => {
  await prisma.notification.updateMany({
    where: { userId: req.session.userId, isRead: false },
    data: { isRead: true }
  });
  res.redirect('/notifications');
});

router.post('/notifications/:answerId', requireLogin, async (req, res) => {
  const answerId = Number(req.params.answerId);
  const action = req.body?.action;
  if (!Number.isInteger(answerId) || answerId < 1 || answerId > 2147483647 ||
      !['open', 'read', 'unread'].includes(action)) throw require('http-errors')(400);

  // IDを直接指定されても、他人の通知は変更できない
  const notice = await prisma.notification.update({
    where: { answerId, userId: req.session.userId },
    data: { isRead: action !== 'unread' },
    select: { answer: { select: { questionId: true } } }
  });
  if (action === 'open') {
    return res.redirect('/questions/' + notice.answer.questionId + '#answer-' + answerId);
  }
  res.redirect('/notifications');
});

module.exports = router;
