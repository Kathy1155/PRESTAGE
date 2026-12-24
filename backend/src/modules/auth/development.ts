import { DEV_USER_ID, DEV_WORKSPACE_ID } from '@prestage/shared';
// 僅供本機開發；不讀取客戶端提供的使用者或工作空間 ID。
export const developmentIdentity = { userId: DEV_USER_ID, workspaceId: DEV_WORKSPACE_ID } as const;
