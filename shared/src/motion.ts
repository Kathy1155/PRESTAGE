import { z } from 'zod';
import { finite, Vector3Schema } from './stage.js';
export const LandmarkSchema = Vector3Schema.extend({ visibility: finite.min(0).max(1) });
export const MotionFrameSchema = z
  .object({ timeMs: z.number().int().nonnegative(), landmarks: z.array(LandmarkSchema).length(33) })
  .strict();
export const MotionClipSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(100),
    formatVersion: z.literal(1),
    source: z.enum(['mock', 'capture']),
    // 動作素材長度上限調整為 60 秒（60000 毫秒），搭配最多 1800 影格與單一素材 2 MiB 限制
    durationMs: z.number().int().positive().max(60000),
    coordinateSystem: z.literal('hip-relative-x-right-y-up-z-front'),
    unit: z.literal('meters'),
    referenceHeight: finite.min(0.5).max(2.5),
    frames: z.array(MotionFrameSchema).min(1).max(1800),
  })
  .strict()
  .superRefine((clip, ctx) => {
    let previous = -1;
    clip.frames.forEach((frame, index) => {
      if (frame.timeMs <= previous || frame.timeMs > clip.durationMs)
        ctx.addIssue({
          code: 'custom',
          path: ['frames', index],
          message: '影格時間必須遞增且位於素材長度內',
        });
      previous = frame.timeMs;
      const l = frame.landmarks[23]!,
        r = frame.landmarks[24]!;
      if (
        l &&
        r &&
        (Math.abs(l.x + r.x) > 0.02 || Math.abs(l.y + r.y) > 0.02 || Math.abs(l.z + r.z) > 0.02)
      )
        ctx.addIssue({
          code: 'custom',
          path: ['frames', index],
          message: '骨架必須以髖部中心為原點',
        });
    });
  });
export type MotionClip = z.infer<typeof MotionClipSchema>;
export type MotionFrame = z.infer<typeof MotionFrameSchema>;
export const LEFT_RIGHT_PAIRS = [
  [1, 4],
  [2, 5],
  [3, 6],
  [7, 8],
  [9, 10],
  [11, 12],
  [13, 14],
  [15, 16],
  [17, 18],
  [19, 20],
  [21, 22],
  [23, 24],
  [25, 26],
  [27, 28],
  [29, 30],
  [31, 32],
] as const;
export function mirrorFrame(frame: MotionFrame): MotionFrame {
  const landmarks = frame.landmarks.map((point) => ({ ...point, x: -point.x }));
  for (const [left, right] of LEFT_RIGHT_PAIRS)
    [landmarks[left], landmarks[right]] = [landmarks[right]!, landmarks[left]!];
  return { timeMs: frame.timeMs, landmarks };
}
