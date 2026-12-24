import { z } from 'zod';
import { finite, Vector3Schema } from './stage.js';
export const DancerSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(60),
    height: finite.min(0.5).max(2.5),
    position: Vector3Schema,
    facing: finite.min(-360).max(360),
    motionId: z.string().uuid().nullable(),
    mirrored: z.boolean(),
    offsetMs: z.number().int().min(-300000).max(300000),
  })
  .strict();
export type Dancer = z.infer<typeof DancerSchema>;
