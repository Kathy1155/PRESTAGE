import { describe, expect, it } from 'vitest';
import { createMockMotion, createMockState } from './fixtures.js';
import { mirrorFrame, MotionClipSchema } from './motion.js';
import { ProjectBundleSchema, ProjectStateSchema, DEV_WORKSPACE_ID } from './project.js';
describe('共用資料交換規格', () => {
  it('合成骨架與 11 人隊形符合規格', () => {
    expect(MotionClipSchema.parse(createMockMotion()).frames[0]!.landmarks).toHaveLength(33);
    expect(ProjectStateSchema.parse(createMockState()).dancers).toHaveLength(11);
  });
  it('鏡像交換左右索引、反射 X，兩次鏡像還原且原素材不變', () => {
    const frame = createMockMotion().frames[1]!;
    const snapshot = structuredClone(frame);
    const mirrored = mirrorFrame(frame);
    expect(mirrored.landmarks[11]!.x).toBe(-frame.landmarks[12]!.x);
    expect(mirrorFrame(mirrored)).toEqual(frame);
    expect(frame).toEqual(snapshot);
  });
  it('拒絕不遞增時間、非 33 點、非髖部中心的骨架', () => {
    const clip = createMockMotion();
    clip.frames[1]!.timeMs = 0;
    expect(MotionClipSchema.safeParse(clip).success).toBe(false);
    const bad = createMockMotion();
    bad.frames[0]!.landmarks.pop();
    expect(MotionClipSchema.safeParse(bad).success).toBe(false);
    const origin = createMockMotion();
    origin.frames[0]!.landmarks[23]!.y = 2;
    expect(MotionClipSchema.safeParse(origin).success).toBe(false);
  });
  it('拒絕重複舞者與不存在的素材參照', () => {
    const state = createMockState();
    state.dancers[1]!.id = state.dancers[0]!.id;
    expect(ProjectStateSchema.safeParse(state).success).toBe(false);
    const missing = createMockState();
    missing.motionIds = [];
    expect(ProjectStateSchema.safeParse(missing).success).toBe(false);
  });
  it('匯入必須附上全部必要短素材', () => {
    const now = new Date().toISOString();
    const bundle = {
      format: 'prestage-project',
      version: 1,
      project: {
        id: crypto.randomUUID(),
        workspaceId: DEV_WORKSPACE_ID,
        name: '測試',
        stateVersion: 1,
        state: createMockState(),
        createdAt: now,
        updatedAt: now,
      },
      motions: [],
    };
    expect(ProjectBundleSchema.safeParse(bundle).success).toBe(false);
    expect(
      ProjectBundleSchema.safeParse({ ...bundle, motions: [createMockMotion()] }).success,
    ).toBe(true);
  });
});
