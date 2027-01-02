import { describe, expect, it } from 'vitest';
import { MotionClipSchema } from '@prestage/shared';
import {
  buildNormalizedMotionClip,
  convertWorldLandmarks,
  getSmartSamplingFps,
} from './motionNormalizer';
import type { RawSampledFrame, RawWorldLandmark } from './motionNormalizer';

// 建立一組假設的 MediaPipe worldLandmarks（Y 向下、Z 朝內）方便進行純函式測試
function makeRawPose(
  overrides?: Partial<Record<number, Partial<RawWorldLandmark>>>,
): RawWorldLandmark[] {
  return Array.from({ length: 33 }, (_, i) => {
    const base: RawWorldLandmark = {
      x: i === 23 ? 0.12 : i === 24 ? -0.08 : i % 2 === 1 ? 0.2 : -0.2,
      // MediaPipe 中頭部 y 為負（上方）、腳部 y 為正（下方）
      y: i < 23 ? -0.45 : i === 23 || i === 24 ? 0.05 : 0.45,
      // MediaPipe 中朝向觀眾（相機）為負 z
      z: i === 0 ? -0.15 : 0.02,
      visibility: 0.95,
    };
    const patch = overrides?.[i];
    return patch ? { ...base, ...patch } : base;
  });
}

describe('成員 A 骨架正規化、髖部歸零、平滑與補值', () => {
  it('依段落秒數決定智慧抽幀速率（30 秒內 25 FPS、31–60 秒 15 FPS）', () => {
    expect(getSmartSamplingFps(12)).toBe(25);
    expect(getSmartSamplingFps(30)).toBe(25);
    expect(getSmartSamplingFps(30.1)).toBe(15);
    expect(getSmartSamplingFps(60)).toBe(15);
  });

  it('將 MediaPipe worldLandmarks 轉為 +X 右、+Y 上、+Z 朝觀眾，並精準歸零至髖部中點', () => {
    const converted = convertWorldLandmarks(makeRawPose());
    const leftHip = converted[23]!;
    const rightHip = converted[24]!;
    const nose = converted[0]!;
    const leftAnkle = converted[27]!;

    // 髖部中點必須為 (0, 0, 0)
    expect(Math.abs(leftHip.x + rightHip.x)).toBeLessThan(1e-6);
    expect(Math.abs(leftHip.y + rightHip.y)).toBeLessThan(1e-6);
    expect(Math.abs(leftHip.z + rightHip.z)).toBeLessThan(1e-6);

    // 轉換後頭部 Y 應大於 0（向上）、腳部 Y 應小於 0（向下）、鼻子 Z 應大於 0（朝向觀眾）
    expect(nose.y).toBeGreaterThan(0);
    expect(leftAnkle.y).toBeLessThan(0);
    expect(nose.z).toBeGreaterThan(0);
  });

  it('短暫低可見度（<= 200ms）沿用最後可信座標並保留低 visibility，超過 200ms 則略過該幀', () => {
    const frames: RawSampledFrame[] = [
      // 第 0ms：全部清晰，左腕 (15) 位於 x=0.30, y=-0.40
      { timeMs: 0, worldLandmarks: makeRawPose({ 15: { x: 0.3, y: -0.4, visibility: 0.95 } }) },
      // 第 120ms（<= 200ms）：左腕突然被遮擋亂飄到 x=0.90，應沿用第 0ms 的可信座標且保留低 visibility
      { timeMs: 120, worldLandmarks: makeRawPose({ 15: { x: 0.9, y: -0.9, visibility: 0.2 } }) },
      // 第 260ms（> 200ms）：左腕仍低於 0.5，超過補值上限應略過整幀
      { timeMs: 260, worldLandmarks: makeRawPose({ 15: { x: 0.9, y: -0.9, visibility: 0.2 } }) },
      // 第 360ms：左腕恢復清晰可見，應保留此幀
      { timeMs: 360, worldLandmarks: makeRawPose({ 15: { x: 0.35, y: -0.42, visibility: 0.92 } }) },
    ];

    const { clip, stats } = buildNormalizedMotionClip(frames, {
      name: '短暫遮擋測試',
      durationMs: 400,
      referenceHeight: 1.7,
      emaAlpha: 1, // 關閉 EMA 以精準驗證補值結果
    });

    expect(MotionClipSchema.safeParse(clip).success).toBe(true);
    expect(clip.frames.map((f) => f.timeMs)).toEqual([0, 120, 360]);
    expect(stats.backfilledPoints).toBe(1);
    expect(stats.skippedProlongedOcclusion).toBe(1);
    // 第 120ms 的左腕應沿用第 0ms 座標，但保留低 visibility = 0.2
    expect(clip.frames[1]!.landmarks[15]!.x).toBeCloseTo(clip.frames[0]!.landmarks[15]!.x, 3);
    expect(clip.frames[1]!.landmarks[15]!.visibility).toBe(0.2);
  });

  it('髖部無法定位（索引 23 或 24 可見度 < 0.5）或無偵測結果時略過該影格', () => {
    const frames: RawSampledFrame[] = [
      { timeMs: 0, worldLandmarks: null },
      { timeMs: 40, worldLandmarks: makeRawPose({ 23: { visibility: 0.3 } }) },
      { timeMs: 80, worldLandmarks: makeRawPose() },
    ];

    const { clip, stats } = buildNormalizedMotionClip(frames, {
      name: '髖部檢查測試',
      durationMs: 200,
      referenceHeight: 1.65,
    });

    expect(stats.skippedNoPose).toBe(1);
    expect(stats.skippedHipMissing).toBe(1);
    expect(clip.frames).toHaveLength(1);
    expect(clip.frames[0]!.timeMs).toBe(80);
  });

  it('EMA 平滑與 60 秒 15 FPS（900 幀）輸出符合 MotionClipSchema 且體積低於 2 MiB', () => {
    const frames: RawSampledFrame[] = Array.from({ length: 900 }, (_, i) => ({
      timeMs: Math.round((i * 60000) / 900),
      worldLandmarks: makeRawPose({
        15: { x: 0.25 + (i % 2 === 0 ? 0.05 : -0.05), y: -0.5, z: -0.1 },
      }),
    }));

    const { clip, stats } = buildNormalizedMotionClip(frames, {
      name: '60 秒完整段落測試',
      durationMs: 60000,
      referenceHeight: 1.72,
    });

    expect(MotionClipSchema.safeParse(clip).success).toBe(true);
    expect(clip.source).toBe('capture');
    expect(clip.frames).toHaveLength(900);
    expect(stats.sizeBytes).toBeLessThan(2 * 1024 * 1024);
  });
});
