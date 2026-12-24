import 'dotenv/config';
import { PrismaClient, Prisma } from '@prisma/client';
import { DEV_USER_ID, DEV_WORKSPACE_ID, createMockMotion, createMockState } from '@prestage/shared';
async function seed() {
  if (process.env.ALLOW_DEV_SEED !== 'yes' || !process.env.DATABASE_URL)
    throw new Error('必須先由 D 確認開發資料庫，並設定 ALLOW_DEV_SEED=yes。');
  const db = new PrismaClient({ log: [] });
  try {
    // 遠端開發資料庫的多次往返可能超過預設 5 秒，仍以單一交易確保初始化原子性。
    await db.$transaction(
      async (tx) => {
        await tx.user.upsert({
          where: { id: DEV_USER_ID },
          update: {},
          create: { id: DEV_USER_ID, displayName: '開發測試者（合成）' },
        });
        await tx.workspace.upsert({
          where: { id: DEV_WORKSPACE_ID },
          update: {},
          create: { id: DEV_WORKSPACE_ID, name: 'PRESTAGE 開發測試舞團' },
        });
        await tx.workspaceMember.upsert({
          where: { workspaceId_userId: { workspaceId: DEV_WORKSPACE_ID, userId: DEV_USER_ID } },
          update: {},
          create: { workspaceId: DEV_WORKSPACE_ID, userId: DEV_USER_ID, role: 'ADMIN' },
        });
        const motion = createMockMotion();
        await tx.motionAsset.upsert({
          where: { id: motion.id },
          update: {},
          create: {
            id: motion.id,
            workspaceId: DEV_WORKSPACE_ID,
            name: motion.name,
            source: 'MOCK',
            durationMs: motion.durationMs,
            sizeBytes: Buffer.byteLength(JSON.stringify(motion)),
            data: motion as unknown as Prisma.InputJsonValue,
          },
        });
        await tx.project.upsert({
          where: { id: '00000000-0000-4000-8000-000000000005' },
          update: {},
          create: {
            id: '00000000-0000-4000-8000-000000000005',
            workspaceId: DEV_WORKSPACE_ID,
            createdById: DEV_USER_ID,
            name: '11 人團舞・Seed 測試',
            state: { create: { data: createMockState() as unknown as Prisma.InputJsonValue } },
          },
        });
      },
      { maxWait: 10000, timeout: 30000 },
    );
    console.info('合成開發資料已建立；既有資料未覆寫。');
  } finally {
    await db.$disconnect();
  }
}
seed().catch((error: unknown) => {
  if (error instanceof Prisma.PrismaClientKnownRequestError && /^P\d{4}$/.test(error.code))
    console.error(`Seed 錯誤代碼：${error.code}`);
  console.error('Seed 未完成，請確認授權旗標、開發資料庫與遷移狀態。');
  process.exitCode = 1;
});
