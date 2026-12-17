// 質問・回答とログインで同じ接続を共有
const { PrismaClient } = require('@prisma/client');
module.exports = new PrismaClient();
