import { z } from 'zod';
import { DancerSchema } from './dancer.js';
import { StageSchema } from './stage.js';
import { FormationSchema } from './formation.js';
import { TimelineSchema } from './timeline.js';
import { MotionClipSchema } from './motion.js';
export const ProjectStateSchema = z
  .object({
    formatVersion: z.literal(1),
    stage: StageSchema,
    dancers: z.array(DancerSchema).max(100),
    motionIds: z.array(z.string().uuid()).max(100),
    formation: FormationSchema.nullable(),
    timeline: TimelineSchema,
  })
  .strict()
  .superRefine((state, ctx) => {
    const ids = new Set(state.dancers.map((dancer) => dancer.id));
    if (
      ids.size !== state.dancers.length ||
      new Set(state.motionIds).size !== state.motionIds.length
    )
      ctx.addIssue({ code: 'custom', message: '舞者或素材 ID 不可重複' });
    for (const dancer of state.dancers) {
      if (
        Math.abs(dancer.position.x) > state.stage.width / 2 ||
        Math.abs(dancer.position.z) > state.stage.depth / 2 ||
        dancer.position.y < 0 ||
        dancer.position.y > 10
      )
        ctx.addIssue({ code: 'custom', message: '舞者超出舞台範圍' });
      if (dancer.motionId && !state.motionIds.includes(dancer.motionId))
        ctx.addIssue({ code: 'custom', message: '舞者指定的動作素材不存在' });
    }
    if (
      state.formation &&
      state.formation.rows.reduce((sum, n) => sum + n, 0) !== state.dancers.length
    )
      ctx.addIssue({ code: 'custom', message: '隊形總人數不符' });
    if (state.timeline.currentTimeMs > state.timeline.durationMs)
      ctx.addIssue({ code: 'custom', message: '播放時間超出時間軸' });
    for (const key of state.timeline.keyframes) {
      if (
        !ids.has(key.dancerId) ||
        key.timeMs > state.timeline.durationMs ||
        Math.abs(key.x) > state.stage.width / 2 ||
        Math.abs(key.z) > state.stage.depth / 2
      )
        ctx.addIssue({ code: 'custom', message: '走位關鍵影格無效' });
    }
  });
export const ProjectSchema = z
  .object({
    id: z.string().uuid(),
    workspaceId: z.string().uuid(),
    name: z.string().trim().min(1).max(100),
    stateVersion: z.number().int().positive(),
    state: ProjectStateSchema,
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export const ProjectBundleSchema = z
  .object({
    format: z.literal('prestage-project'),
    version: z.literal(1),
    project: ProjectSchema,
    motions: z.array(MotionClipSchema).max(100),
  })
  .strict()
  .superRefine((bundle, ctx) => {
    const ids = new Set(bundle.motions.map((motion) => motion.id));
    if (
      ids.size !== bundle.motions.length ||
      bundle.project.state.motionIds.some((id) => !ids.has(id))
    )
      ctx.addIssue({ code: 'custom', message: '匯入檔案缺少必要素材或素材重複' });
  });
export type ProjectState = z.infer<typeof ProjectStateSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type ProjectBundle = z.infer<typeof ProjectBundleSchema>;
export type ApiResponse<T> = { data: T; meta: { mode: 'mock' | 'database' } };
export type ApiError = { error: { code: string; message: string } };
export const DEV_USER_ID = '00000000-0000-4000-8000-000000000001';
export const DEV_WORKSPACE_ID = '00000000-0000-4000-8000-000000000002';
