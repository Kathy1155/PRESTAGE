import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
// 僅離線解析 Schema；使用不連線的佔位值，不讀取真實 .env。
const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'validate'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    DATABASE_URL: 'postgresql://offline:offline@127.0.0.1:5432/offline',
    DIRECT_URL: 'postgresql://offline:offline@127.0.0.1:5432/offline',
  },
});
process.exitCode = result.status ?? 1;
