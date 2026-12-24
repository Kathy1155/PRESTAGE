import type { PrismaClient } from '@prisma/client';
import { developmentIdentity } from '../auth/development.js';
import { AppError } from '../../middleware/errors.js';
export async function requireDevelopmentMembership(db: PrismaClient) {
  const member = await db.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId: developmentIdentity.workspaceId,
        userId: developmentIdentity.userId,
      },
    },
  });
  if (!member || member.role === 'VIEWER')
    throw new AppError(403, 'FORBIDDEN', '尚未建立可編輯的開發工作空間，請由 D 確認 Seed 設定。');
}
