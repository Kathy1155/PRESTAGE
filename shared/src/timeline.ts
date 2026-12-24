import { z } from 'zod';
export const TimelineSchema = z
  .object({
    durationMs: z.number().int().min(1000).max(300000),
    currentTimeMs: z.number().int().nonnegative(),
    keyframes: z
      .array(
        z
          .object({
            dancerId: z.string().uuid(),
            timeMs: z.number().int().nonnegative(),
            x: z.number().finite(),
            z: z.number().finite(),
          })
          .strict(),
      )
      .max(1000),
  })
  .strict();
export type Timeline = z.infer<typeof TimelineSchema>;
