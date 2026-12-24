import { z } from 'zod';
export const finite = z.number().finite();
export const Vector3Schema = z.object({ x: finite, y: finite, z: finite }).strict();
export type Vector3 = z.infer<typeof Vector3Schema>;
export const StageSchema = z
  .object({
    width: finite.min(1).max(100),
    depth: finite.min(1).max(100),
    height: finite.min(0).max(10),
    judgePosition: Vector3Schema,
    view: z.enum(['front', 'side', 'top', 'judge']),
  })
  .strict();
export type Stage = z.infer<typeof StageSchema>;
