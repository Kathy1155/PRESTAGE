import 'dotenv/config';
import { createMockMotion, createMockState, DEV_WORKSPACE_ID, DEV_USER_ID } from '@prestage/shared';
import { createApp } from './app.js';
import { MemoryMotionRepository, MemoryProjectRepository } from './database/memory.js';
import {
  createPrisma,
  PrismaMotionRepository,
  PrismaProjectRepository,
} from './database/prisma.js';
import { requireDevelopmentMembership } from './modules/workspaces/access.js';
import type { ApiDependencies } from './routes/api.js';
async function main() {
  const mode = process.env.DATA_MODE ?? 'mock';
  if (mode !== 'mock' && mode !== 'database')
    throw new Error('DATA_MODE 必須為 mock 或 database。');
  let deps: ApiDependencies;
  let cleanup = async () => {};
  if (mode === 'database') {
    if (!process.env.DATABASE_URL || !process.env.DIRECT_URL)
      throw new Error('請先在本機設定 DATABASE_URL 與 DIRECT_URL。');
    const db = createPrisma();
    deps = {
      mode,
      projects: new PrismaProjectRepository(db),
      motions: new PrismaMotionRepository(db),
      databaseHealth: async () => {
        await db.$queryRaw`SELECT 1`;
        return true;
      },
      authorize: () => requireDevelopmentMembership(db),
    };
    cleanup = () => db.$disconnect();
  } else {
    const projects = new MemoryProjectRepository(),
      motions = new MemoryMotionRepository();
    await motions.create(DEV_WORKSPACE_ID, createMockMotion());
    await projects.create(DEV_WORKSPACE_ID, DEV_USER_ID, '11 人團舞・測試專案', createMockState());
    deps = { mode, projects, motions, databaseHealth: async () => false };
  }
  const port = Number(process.env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 設定無效。');
  const server = createApp(deps).listen(port, '127.0.0.1', () => {
    console.info(
      `PRESTAGE API：http://127.0.0.1:${port}（${mode === 'mock' ? 'Mock 記憶體模式；重啟清空' : '資料庫模式'}）`,
    );
  });
  const close = () => {
    server.close(() => {
      void cleanup().finally(() => process.exit(0));
    });
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  server.on('error', () => {
    console.error('API 啟動失敗，請確認連接埠未被占用。');
    void cleanup().finally(() => process.exit(1));
  });
}
main().catch(() => {
  console.error('後端啟動失敗，請檢查本機環境設定。未輸出敏感連線資訊。');
  process.exitCode = 1;
});
