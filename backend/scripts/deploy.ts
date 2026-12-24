import 'dotenv/config';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

if (!process.env.DATABASE_URL || !process.env.DIRECT_URL) {
  console.error('尚未設定本機資料庫連線，未執行遷移。');
  process.exitCode = 1;
} else {
  // 此指令只應在 D 確認目標及取得授權後手動執行；不在安裝或啟動時執行。
  const require = createRequire(import.meta.url);
  const result = spawnSync(
    process.execPath,
    [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
    {
      stdio: 'pipe',
      env: process.env,
      windowsHide: true,
    },
  );
  if (result.status === 0) console.info('版本控制內的資料庫遷移已套用完成。');
  else {
    // 不轉送 Prisma 原始輸出，避免錯誤連線字串出現在終端或日誌。
    console.error(
      '遷移未完成。請由 D 在本機核對連線、資料庫結構與遷移狀態；請勿重設或清空資料庫。',
    );
    process.exitCode = 1;
  }
}
