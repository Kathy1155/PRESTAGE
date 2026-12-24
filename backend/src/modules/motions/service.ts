import { MotionClipSchema } from '@prestage/shared';
import { AppError } from '../../middleware/errors.js';
export const MAX_MOTION_BYTES = 2 * 1024 * 1024;
export function validateMotion(input: unknown) {
  if (Buffer.byteLength(JSON.stringify(input)) > MAX_MOTION_BYTES)
    throw new AppError(413, 'MOTION_TOO_LARGE', '單一短動作素材最多 2 MiB。');
  return MotionClipSchema.parse(input);
}
