import { ProjectStateSchema } from '@prestage/shared';
import type { ProjectState } from '@prestage/shared';
import type { MotionRepository } from '../../database/repositories.js';
import { AppError } from '../../middleware/errors.js';
export async function validateStateMotions(
  workspaceId: string,
  state: ProjectState,
  motions: MotionRepository,
) {
  ProjectStateSchema.parse(state);
  for (const id of state.motionIds) {
    try {
      await motions.get(workspaceId, id);
    } catch (error) {
      if (!(error instanceof AppError) || error.status !== 404) throw error;
      throw new AppError(400, 'INVALID_MOTION_REFERENCE', '專案參照了目前工作空間不存在的素材。');
    }
  }
}
