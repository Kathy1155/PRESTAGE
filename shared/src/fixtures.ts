import type { MotionClip } from './motion.js';
import type { ProjectState } from './project.js';
export const MOCK_MOTION_ID = '00000000-0000-4000-8000-000000000003';
export function createMockMotion(): MotionClip {
  return {
    id: MOCK_MOTION_ID,
    name: '測試骨架・抬手（合成資料）',
    formatVersion: 1,
    source: 'mock',
    durationMs: 3000,
    coordinateSystem: 'hip-relative-x-right-y-up-z-front',
    unit: 'meters',
    referenceHeight: 1.7,
    frames: [0, 1000, 2000, 3000].map((timeMs) => ({
      timeMs,
      landmarks: Array.from({ length: 33 }, (_, i) => {
        if (i === 23 || i === 24) return { x: i === 23 ? -0.1 : 0.1, y: 0, z: 0, visibility: 1 };
        return {
          x: i % 2 ? -0.2 : 0.2,
          y: i < 23 ? 0.4 + (i === 15 || i === 16 ? timeMs / 10000 : 0) : -0.4,
          z: 0,
          visibility: 1,
        };
      }),
    })),
  };
}
export function createMockState(): ProjectState {
  return {
    formatVersion: 1,
    stage: {
      width: 12,
      depth: 8,
      height: 0.6,
      judgePosition: { x: 0, y: 1.6, z: 12 },
      view: 'top',
    },
    dancers: Array.from({ length: 11 }, (_, i) => {
      const row = i < 4 ? 0 : i < 7 ? 1 : 2;
      const start = row === 0 ? 0 : row === 1 ? 4 : 7;
      const count = row === 1 ? 3 : 4;
      return {
        id: `00000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`,
        name: `舞者 ${String(i + 1).padStart(2, '0')}`,
        height: 1.55 + (i % 5) * 0.05,
        position: { x: (i - start - (count - 1) / 2) * 1.8, y: 0, z: (1 - row) * 2 },
        facing: 0,
        motionId: MOCK_MOTION_ID,
        mirrored: false,
        offsetMs: 0,
      };
    }),
    motionIds: [MOCK_MOTION_ID],
    formation: {
      id: '00000000-0000-4000-8000-000000000004',
      name: '前 4・中 3・後 4',
      rows: [4, 3, 4],
      spacingX: 1.8,
      spacingZ: 2,
    },
    timeline: { durationMs: 10000, currentTimeMs: 0, keyframes: [] },
  };
}
