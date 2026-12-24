import { describe, expect, it } from 'vitest';
import { createMockMotion, createMockState } from '@prestage/shared';
import { createDancer, executeCommands } from './commands';
import { motionTimeMs } from './playback';
describe('純函式編排引擎', () => {
  it('前中後各排以中心對稱，前排位於正 Z', () => {
    const next = executeCommands(createMockState(), [
      { type: 'setFormation', rows: [4, 3, 4], spacingX: 2, spacingZ: 2 },
    ]);
    expect(next.dancers.slice(0, 4).map((d) => d.position.x)).toEqual([-3, -1, 1, 3]);
    expect(next.dancers[0]!.position.z).toBe(2);
    expect(next.dancers[10]!.position.z).toBe(-2);
  });
  it('整批指令失敗時原始狀態完全不變', () => {
    const state = createMockState(),
      snapshot = structuredClone(state),
      id = state.dancers[0]!.id;
    expect(() =>
      executeCommands(state, [
        { type: 'setHeight', dancerId: id, height: 1.8 },
        { type: 'moveDancer', dancerId: id, position: { x: 999, y: 0, z: 0 } },
      ]),
    ).toThrow();
    expect(state).toEqual(snapshot);
  });
  it('拒絕錯誤人數、不存在的舞者、超界舞台縮小及未知指令', () => {
    const state = createMockState();
    for (const commands of [
      [{ type: 'setFormation', rows: [4, 4], spacingX: 1, spacingZ: 1 }],
      [{ type: 'setMirror', dancerIds: [crypto.randomUUID()], mirrored: true }],
      [{ type: 'setStage', stage: { ...state.stage, width: 1 } }],
      [{ type: 'executeCode', code: '任意程式碼' }],
    ])
      expect(() => executeCommands(state, commands)).toThrow();
  });
  it('支援新增與移除，移除時一併清除走位與隊形摘要', () => {
    const added = createDancer(12),
      state = executeCommands(createMockState(), [{ type: 'addDancer', dancer: added }]);
    expect(state.dancers).toHaveLength(12);
    expect(state.formation).toBeNull();
    state.timeline.keyframes = [{ dancerId: added.id, timeMs: 1000, x: 0, z: 0 }];
    const removed = executeCommands(state, [{ type: 'removeDancer', dancerId: added.id }]);
    expect(removed.dancers).toHaveLength(11);
    expect(removed.timeline.keyframes).toEqual([]);
  });
  it('鏡像與時間差不改變舞台站位及原始素材', () => {
    const state = createMockState(),
      id = state.dancers[0]!.id,
      clip = createMockMotion(),
      original = structuredClone(clip);
    const next = executeCommands(state, [
      { type: 'setMirror', dancerIds: [id], mirrored: true },
      { type: 'setOffset', dancerId: id, offsetMs: 1000 },
    ]);
    expect(next.dancers[0]!.position).toEqual(state.dancers[0]!.position);
    expect(motionTimeMs(500, next.dancers[0]!, clip)).toBeNull();
    expect(motionTimeMs(2000, next.dancers[0]!, clip)).toBe(1000);
    expect(clip).toEqual(original);
  });
  it('拒絕不存在的素材，支援身高與面向更新', () => {
    const state = createMockState(),
      id = state.dancers[0]!.id;
    expect(() =>
      executeCommands(state, [
        { type: 'assignMotion', dancerIds: [id], motionId: crypto.randomUUID() },
      ]),
    ).toThrow();
    const next = executeCommands(state, [
      { type: 'setHeight', dancerId: id, height: 1.9 },
      { type: 'updateDancer', dancerId: id, changes: { facing: 90 } },
    ]);
    expect(next.dancers[0]).toMatchObject({ height: 1.9, facing: 90 });
  });
});
