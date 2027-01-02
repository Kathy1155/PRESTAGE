import { useEffect, useRef, useState } from 'react';
import type { MotionClip, MotionFrame } from '@prestage/shared';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { POSE_CONNECTIONS } from './poseDetector';

export interface SkeletonPreviewProps {
  clip: MotionClip;
}

type PreviewView = 'front' | 'side';
type LandmarkPoint = MotionFrame['landmarks'][number];

// 將毫秒轉為「分:秒.十分之一秒」（例如 4200 -> 00:04.2）
function formatTimeMs(ms: number): string {
  const totalTenths = Math.max(0, Math.round(ms / 100));
  const minutes = Math.floor(totalTenths / 600);
  const seconds = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

// 依指定時間點從 MotionClip JSON 中做線性插值，模擬組員 B 舞台播放時的平滑影格過渡
function sampleLandmarksAtTime(clip: MotionClip, timeMs: number): LandmarkPoint[] {
  const frames = clip.frames;
  if (frames.length === 0) return [];
  if (frames.length === 1) return frames[0]!.landmarks;

  const clamped = Math.max(0, Math.min(clip.durationMs, timeMs));
  let before = frames[0]!;
  let after = frames[frames.length - 1]!;

  for (let i = 1; i < frames.length; i += 1) {
    if (frames[i]!.timeMs >= clamped) {
      before = frames[i - 1]!;
      after = frames[i]!;
      break;
    }
  }

  const span = after.timeMs - before.timeMs;
  const ratio = span > 0 ? Math.min(1, Math.max(0, (clamped - before.timeMs) / span)) : 0;

  return before.landmarks.map((left, index) => {
    const right = after.landmarks[index]!;
    return {
      x: left.x + (right.x - left.x) * ratio,
      y: left.y + (right.y - left.y) * ratio,
      z: left.z + (right.z - left.z) * ratio,
      visibility: left.visibility + (right.visibility - left.visibility) * ratio,
    };
  });
}

// 單純讀取 MotionClip JSON 繪製 2D 骨架回放動畫（完全不依賴原影片，用來驗證輸出的動作資料品質）
export function SkeletonPreview({ clip }: SkeletonPreviewProps) {
  const [playing, setPlaying] = useState(true);
  const [timeMs, setTimeMs] = useState(0);
  const [view, setView] = useState<PreviewView>('front');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timeRef = useRef(0);

  // 使用 requestAnimationFrame 以 60 FPS 推進回放時間（播到結尾自動從頭循環）
  useEffect(() => {
    if (!playing) return;

    let frameId = 0;
    let lastTimestamp = performance.now();

    const tick = (now: number) => {
      const elapsed = now - lastTimestamp;
      lastTimestamp = now;
      const next = (timeRef.current + elapsed) % Math.max(1, clip.durationMs);
      timeRef.current = next;
      setTimeMs(next);
      frameId = window.requestAnimationFrame(tick);
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [playing, clip.durationMs]);

  // 每次時間點或視角改變時，將對應的 33 個 3D 關節點投影繪製到 2D <canvas>
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.clientWidth || 320;
    const height = canvas.clientHeight || 220;
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 全部色彩皆從 CSS Variables 讀取，維持專案莫蘭迪色系統一
    const styles = getComputedStyle(document.documentElement);
    const stageBg = styles.getPropertyValue('--stage').trim();
    const gridColor = styles.getPropertyValue('--stage-outline').trim();
    const boneColor = styles.getPropertyValue('--marker-ring').trim();
    const goodJointColor = styles.getPropertyValue('--success').trim();
    const lowJointColor = styles.getPropertyValue('--warning').trim();
    const strokeColor = styles.getPropertyValue('--card').trim();
    const labelColor = styles.getPropertyValue('--text-stage-label').trim();

    ctx.fillStyle = stageBg;
    ctx.fillRect(0, 0, width, height);

    const centerX = width / 2;
    const hipOriginY = height * 0.48;
    const pxPerMeter = height * 0.44;

    // 畫出淡淡的髖部原點參考線，方便確認骨架有沒有以髖部 (0,0) 為中心且不上下顛倒
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, hipOriginY);
    ctx.lineTo(width, hipOriginY);
    ctx.moveTo(centerX, 0);
    ctx.lineTo(centerX, height);
    ctx.stroke();
    ctx.setLineDash([]);

    const landmarks = sampleLandmarksAtTime(clip, timeMs);
    if (landmarks.length !== 33) return;

    // 依視角投影：正面視角看 (X, Y)，側面視角看 (Z, Y) 以檢查前後傾與深淺動作
    const project = (point: LandmarkPoint) => {
      const horizontal = view === 'front' ? point.x : point.z;
      return {
        x: centerX + horizontal * pxPerMeter,
        // Canvas 的 Y 軸向下，因此把 PRESTAGE 向上的 +Y 減去 hipOriginY
        y: hipOriginY - point.y * pxPerMeter,
      };
    };

    // 1. 畫骨架連線
    ctx.strokeStyle = boneColor;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    for (const [startIdx, endIdx] of POSE_CONNECTIONS) {
      const a = landmarks[startIdx];
      const b = landmarks[endIdx];
      if (!a || !b) continue;
      const p1 = project(a);
      const p2 = project(b);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }

    // 2. 在鼻子（索引 0）畫一顆淡淡的頭部外框，讓整體舞姿方向更好辨識
    const nose = landmarks[0];
    if (nose) {
      const headPos = project(nose);
      ctx.beginPath();
      ctx.arc(headPos.x, headPos.y, 11, 0, Math.PI * 2);
      ctx.strokeStyle = boneColor;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // 3. 畫 33 個關節點（綠點：清晰可信；紅粉點：遮擋或補值點）
    for (const point of landmarks) {
      const pos = project(point);
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = point.visibility >= 0.5 ? goodJointColor : lowJointColor;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = strokeColor;
      ctx.stroke();
    }

    // 4. 左上角標示目前檢視方向
    ctx.fillStyle = labelColor;
    ctx.font = '10px system-ui, sans-serif';
    ctx.fillText(view === 'front' ? '正面視角（觀眾看舞台）' : '側面視角（檢查前後深度）', 10, 16);
  }, [clip, timeMs, view]);

  const handleSeek = (nextMs: number) => {
    timeRef.current = nextMs;
    setTimeMs(nextMs);
  };

  const handleRestart = () => {
    timeRef.current = 0;
    setTimeMs(0);
    setPlaying(true);
  };

  return (
    <div
      style={{
        marginTop: 4,
        background: 'var(--card)',
        border: '1px solid var(--border)',
        borderRadius: 6,
        overflow: 'hidden',
      }}
    >
      <canvas
        ref={canvasRef}
        aria-label="骨架動作回放預覽"
        style={{ width: '100%', height: 220, display: 'block' }}
      />

      <div
        style={{
          padding: '8px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          background: 'var(--background)',
          borderTop: '1px solid var(--border)',
        }}
      >
        {/* 播放／暫停、重播與進度條 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            onClick={() => setPlaying((prev) => !prev)}
            style={{ fontSize: 11, padding: '4px 8px' }}
          >
            {playing ? <Pause size={12} /> : <Play size={12} />}
            {playing ? '暫停' : '播放'}
          </button>
          <button
            type="button"
            aria-label="從頭重播"
            onClick={handleRestart}
            style={{ fontSize: 11, padding: '4px 6px' }}
          >
            <RotateCcw size={12} />
          </button>
          <input
            type="range"
            aria-label="骨架預覽時間軸"
            min={0}
            max={clip.durationMs}
            step={20}
            value={Math.round(timeMs)}
            onChange={(e) => {
              setPlaying(false);
              handleSeek(Number(e.target.value));
            }}
            style={{
              flex: 1,
              padding: 0,
              border: 0,
              height: 16,
              background: 'transparent',
              accentColor: 'var(--accent)',
            }}
          />
          <span
            className="muted"
            style={{ fontSize: 11, fontVariantNumeric: 'tabular-nums', flex: 'none' }}
          >
            {formatTimeMs(timeMs)} / {formatTimeMs(clip.durationMs)}
          </span>
        </div>

        {/* 正面／側面視角切換 */}
        <div
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
        >
          <span className="muted" style={{ fontSize: 10 }}>
            此預覽完全由輸出的骨架資料即時播放
          </span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              onClick={() => setView('front')}
              style={{
                fontSize: 10,
                padding: '3px 8px',
                background: view === 'front' ? 'var(--surface-selected)' : 'transparent',
                borderColor: view === 'front' ? 'var(--border-selected)' : 'var(--border)',
              }}
            >
              正面視角
            </button>
            <button
              type="button"
              onClick={() => setView('side')}
              style={{
                fontSize: 10,
                padding: '3px 8px',
                background: view === 'side' ? 'var(--surface-selected)' : 'transparent',
                borderColor: view === 'side' ? 'var(--border-selected)' : 'var(--border)',
              }}
            >
              側面視角
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
