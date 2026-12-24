import type { Dancer, MotionClip } from '@prestage/shared';
// 正 offset 代表延後開始；素材播放結束後停在最後影格，暫不自動循環。
export function motionTimeMs(timeMs: number, dancer: Dancer, clip: MotionClip): number | null {
  const local = timeMs - dancer.offsetMs;
  return local < 0 ? null : Math.min(local, clip.durationMs);
}
