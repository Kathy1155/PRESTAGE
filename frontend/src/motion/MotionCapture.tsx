import type { MotionClip } from '@prestage/shared';
import { Video } from 'lucide-react';
export type MotionCaptureInput =
  { kind: 'video'; file: File } | { kind: 'camera'; stream: MediaStream };
export type CaptureMotion = (
  input: MotionCaptureInput,
  options: { signal?: AbortSignal; onProgress: (ratio: number) => void },
) => Promise<MotionClip>;
export interface MotionCaptureProps {
  onClipReady: (clip: MotionClip) => void;
  onError: (message: string) => void;
}
export function MotionCapture(_props: MotionCaptureProps) {
  return (
    <div className="module-placeholder">
      <Video size={15} />
      <span>影片辨識 / 攝影機</span>
      <small>開發中 · 成員 A</small>
    </div>
  );
}
