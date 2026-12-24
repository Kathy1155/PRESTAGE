import 'dotenv/config';
import { createPrisma } from '../src/database/prisma.js';
if (!process.env.DATABASE_URL) {
  console.error('尚未設定本機 DATABASE_URL，未執行資料庫測試。');
  process.exitCode = 1;
} else {
  const db = createPrisma();
  try {
    await db.$queryRaw`SELECT 1`;
    console.info('資料庫唯讀連線檢查成功。');
  } catch {
    console.error('資料庫連線失敗，請在本機確認 URI、密碼編碼、網路及 SSL 設定。');
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
