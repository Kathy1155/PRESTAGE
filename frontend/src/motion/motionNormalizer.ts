import { MotionClipSchema } from '@prestage/shared';
import type { MotionClip, MotionFrame } from '@prestage/shared';

// 單一原始 3D 關節點（對應 MediaPipe worldLandmarks 的格式）
export interface RawWorldLandmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

// 逐幀擷取階段收集到的單筆原始樣本（若該幀未偵測到人，worldLandmarks 為 null）
export interface RawSampledFrame {
  timeMs: number;
  worldLandmarks: RawWorldLandmark[] | null;
}

// 產生正式 MotionClip 時所需的專案參數
export interface NormalizeClipOptions {
  id?: string;
  name: string;
  durationMs: number;
  referenceHeight: number;
  // EMA 平滑係數（預設 0.45，數值越小越平滑、越大越跟手）
  emaAlpha?: number;
  // 可見度門檻（規格書規定 < 0.5 視為缺失）
  visibilityThreshold?: number;
  // 短暫缺失允許沿用最後可信座標的最長時間（規格書規定 200ms）
  maxBackfillMs?: number;
}

// 正規化處理後的統計結果（供測試與錯誤診斷使用）
export interface NormalizationStats {
  sampledFrames: number;
  keptFrames: number;
  skippedNoPose: number;
  skippedHipMissing: number;
  skippedProlongedOcclusion: number;
  backfilledPoints: number;
  sizeBytes: number;
}

export interface NormalizedMotionResult {
  clip: MotionClip;
  stats: NormalizationStats;
}

export const MAX_MOTION_DURATION_MS = 60000; // 單一動作素材長度上限（60 秒）
export const MAX_MOTION_FRAMES = 1800; // 單一動作素材影格數上限
export const MAX_MOTION_BYTES = 2 * 1024 * 1024; // 後端允許單一動作素材 JSON 上限（2 MiB）
export const DEFAULT_VISIBILITY_THRESHOLD = 0.5;
export const DEFAULT_MAX_BACKFILL_MS = 200;
export const DEFAULT_EMA_ALPHA = 0.45;

// 判斷嚴重遮擋時檢查的核心肢體關節（肩 11/12、肘 13/14、腕 15/16、膝 25/26、踝 27/28）
// 臉部細節（0–10）與手指／腳尖（17–22、29–32）在戴帽或轉身時容易短時間被擋，不應因此丟棄整個影格
const CORE_LIMB_INDICES = new Set([11, 12, 13, 14, 15, 16, 25, 26, 27, 28]);

type LandmarkPoint = MotionFrame['landmarks'][number];

function clampVisibility(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

// 四捨五入工具：座標留 4 位小數（0.1 公釐精度）、可見度留 3 位小數，有效瘦身 JSON 體積
function roundCoord(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function roundVisibility(value: number): number {
  return Math.round(clampVisibility(value) * 1000) / 1000;
}

// 依裁切後的段落秒數決定智慧抽幀速率：30 秒內 25 FPS、31–60 秒 15 FPS
export function getSmartSamplingFps(segmentDurationSec: number): number {
  return segmentDurationSec <= 30 ? 25 : 15;
}

// 將 33 點以左右髖部（索引 23、24）中點平移歸零，確保符合 MotionClipSchema 容差 <= 0.02m
export function centerLandmarksOnHip(landmarks: LandmarkPoint[]): LandmarkPoint[] {
  const leftHip = landmarks[23];
  const rightHip = landmarks[24];
  if (!leftHip || !rightHip) return landmarks;

  const hipX = (leftHip.x + rightHip.x) / 2;
  const hipY = (leftHip.y + rightHip.y) / 2;
  const hipZ = (leftHip.z + rightHip.z) / 2;

  return landmarks.map((point) => ({
    x: point.x - hipX,
    y: point.y - hipY,
    z: point.z - hipZ,
    visibility: point.visibility,
  }));
}

// 將 MediaPipe 原始 worldLandmarks（Y 向下、Z 朝內）轉成 PRESTAGE 座標系（+X 右、+Y 上、+Z 朝觀眾）並髖部歸零
export function convertWorldLandmarks(raw: RawWorldLandmark[]): LandmarkPoint[] {
  const converted = raw.map((point) => ({
    x: Number.isFinite(point.x) ? point.x : 0,
    y: Number.isFinite(point.y) ? -point.y : 0,
    z: Number.isFinite(point.z) ? -point.z : 0,
    visibility: clampVisibility(point.visibility),
  }));
  return centerLandmarksOnHip(converted);
}

// 將一段逐幀擷取的原始骨架樣本正規化為通過 MotionClipSchema 驗證的正式 MotionClip
export function buildNormalizedMotionClip(
  rawFrames: RawSampledFrame[],
  options: NormalizeClipOptions,
): NormalizedMotionResult {
  const alpha = options.emaAlpha ?? DEFAULT_EMA_ALPHA;
  const visibilityThreshold = options.visibilityThreshold ?? DEFAULT_VISIBILITY_THRESHOLD;
  const maxBackfillMs = options.maxBackfillMs ?? DEFAULT_MAX_BACKFILL_MS;
  const durationMs = Math.min(MAX_MOTION_DURATION_MS, Math.max(1, Math.round(options.durationMs)));

  const stats: NormalizationStats = {
    sampledFrames: rawFrames.length,
    keptFrames: 0,
    skippedNoPose: 0,
    skippedHipMissing: 0,
    skippedProlongedOcclusion: 0,
    backfilledPoints: 0,
    sizeBytes: 0,
  };

  // 記錄每個關節點最後一次「清晰可見（visibility >= 0.5）」的座標與時間點
  const lastTrusted: Array<{ x: number; y: number; z: number; timeMs: number } | null> = Array.from(
    { length: 33 },
    () => null,
  );

  // 保存前一個通過驗證的平滑影格，供 EMA 濾波使用
  let prevSmoothed: LandmarkPoint[] | null = null;
  let prevTimeMs = -1;
  const outputFrames: MotionFrame[] = [];

  for (const sample of rawFrames) {
    if (outputFrames.length >= MAX_MOTION_FRAMES) break;

    const timeMs = Math.min(durationMs, Math.max(0, Math.round(sample.timeMs)));
    // 確保影格時間嚴格遞增且不超過素材總長
    if (timeMs <= prevTimeMs) continue;

    if (!sample.worldLandmarks || sample.worldLandmarks.length !== 33) {
      stats.skippedNoPose += 1;
      continue;
    }

    // 規格書規則：左右髖部（23、24）任一點無法定位時，無法穩定建立髖部原點，直接略過該影格
    const rawLeftHip = sample.worldLandmarks[23];
    const rawRightHip = sample.worldLandmarks[24];
    if (
      !rawLeftHip ||
      !rawRightHip ||
      clampVisibility(rawLeftHip.visibility) < visibilityThreshold ||
      clampVisibility(rawRightHip.visibility) < visibilityThreshold
    ) {
      stats.skippedHipMissing += 1;
      continue;
    }

    // 1. 座標系轉換 + 髖部中心歸零
    const converted = convertWorldLandmarks(sample.worldLandmarks);

    // 2. 缺失點檢查與短暫補值（<= 200ms 沿用最後可信座標並保留低 visibility；核心肢體超過 200ms 則略過該幀）
    let prolongedCoreOcclusion = false;
    let frameBackfillCount = 0;
    const repaired: LandmarkPoint[] = converted.map((point, index) => {
      if (point.visibility >= visibilityThreshold) {
        return point;
      }

      const trusted = lastTrusted[index];
      if (trusted && timeMs - trusted.timeMs <= maxBackfillMs) {
        frameBackfillCount += 1;
        return {
          x: trusted.x,
          y: trusted.y,
          z: trusted.z,
          visibility: point.visibility, // 保留原本的低 visibility，讓下游組員 B 也能知道這是補值點
        };
      }

      if (CORE_LIMB_INDICES.has(index) && trusted && timeMs - trusted.timeMs > maxBackfillMs) {
        prolongedCoreOcclusion = true;
      }

      return point;
    });

    if (prolongedCoreOcclusion) {
      stats.skippedProlongedOcclusion += 1;
      continue;
    }

    // 只有確定保留此影格時，才更新各關節點的可信快取與補值統計
    stats.backfilledPoints += frameBackfillCount;
    for (let i = 0; i < 33; i += 1) {
      const point = converted[i]!;
      if (point.visibility >= visibilityThreshold) {
        lastTrusted[i] = { x: point.x, y: point.y, z: point.z, timeMs };
      }
    }

    // 3. EMA 指數移動平均平滑濾波（首幀直接使用，後續幀與前一幀加權平均減少抖動）
    const smoothed: LandmarkPoint[] = prevSmoothed
      ? repaired.map((point, index) => {
          const prev = prevSmoothed![index]!;
          return {
            x: alpha * point.x + (1 - alpha) * prev.x,
            y: alpha * point.y + (1 - alpha) * prev.y,
            z: alpha * point.z + (1 - alpha) * prev.z,
            visibility: point.visibility,
          };
        })
      : repaired;

    // 4. 平滑後再做一次髖部歸零並四捨五入瘦身，確保每一幀嚴格通過髖部原點檢查
    const recentered = centerLandmarksOnHip(smoothed);
    prevSmoothed = recentered;

    const roundedLandmarks: LandmarkPoint[] = recentered.map((point) => ({
      x: roundCoord(point.x),
      y: roundCoord(point.y),
      z: roundCoord(point.z),
      visibility: roundVisibility(point.visibility),
    }));

    outputFrames.push({ timeMs, landmarks: roundedLandmarks });
    prevTimeMs = timeMs;
  }

  if (outputFrames.length === 0) {
    throw new Error(
      '這段影片中未能辨識出有效的全身動作影格，請確認舞者正面全身入鏡且光線充足後再試一次。',
    );
  }

  const candidateClip: MotionClip = {
    id: options.id ?? crypto.randomUUID(),
    name: options.name.trim().slice(0, 100),
    formatVersion: 1,
    source: 'capture',
    durationMs,
    coordinateSystem: 'hip-relative-x-right-y-up-z-front',
    unit: 'meters',
    referenceHeight: options.referenceHeight,
    frames: outputFrames,
  };

  // 以共用 Zod Schema 嚴格驗證，保證送往主系統與組員 B 的資料 100% 合法
  const validatedClip = MotionClipSchema.parse(candidateClip);
  const sizeBytes = new TextEncoder().encode(JSON.stringify(validatedClip)).length;

  if (sizeBytes > MAX_MOTION_BYTES) {
    throw new Error('辨識後的動作資料超過 2 MiB 大小上限，請縮短裁切段落後再試一次。');
  }

  stats.keptFrames = validatedClip.frames.length;
  stats.sizeBytes = sizeBytes;

  return { clip: validatedClip, stats };
}
