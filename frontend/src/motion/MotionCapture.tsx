import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, PointerEvent } from 'react';
import type { MotionClip } from '@prestage/shared';
import {
  CheckCircle2,
  Download,
  Flag,
  Pause,
  Play,
  Scan,
  Scissors,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  detectSingleFramePose,
  drawPoseOverlay2D,
  extractMotionClipFromSegment,
  isAbortError,
} from './poseDetector';
import type { SingleFramePoseResult } from './poseDetector';
import type { NormalizedMotionResult } from './motionNormalizer';
import { SkeletonPreview } from './SkeletonPreview';

// 這個檔案主要是提供使用者可以上傳單人舞蹈影片，並進行動作辨識

// 對接介面
export type MotionCaptureInput =
  { kind: 'video'; file: File } | { kind: 'camera'; stream: MediaStream };

export type CaptureMotion = (
  input: MotionCaptureInput,
  options: { signal?: AbortSignal; onProgress: (ratio: number) => void },
) => Promise<MotionClip>;

export interface MotionCaptureProps {
  onClipReady: (clip: MotionClip) => void;
  onError: (message: string) => void; // 錯誤訊息
}

// 裁切預處理完成後，MediaPipe 抽幀辨識的段落設定
export interface PreparedVideoSegment {
  fileName: string;
  clipName: string;
  referenceHeight: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  targetFps: number;
  estimatedFrames: number;
}

const MAX_DURATION_SEC = 60; // 影片長度限制（裁切後的匯入段落上限為 60 秒，原片長度不限）
const MIN_TRIM_DURATION_SEC = 0.5; // 裁切段落最短長度，避免起終點重疊導致 0 秒
const HIGH_FPS_THRESHOLD_SEC = 30; // 30 秒內採較高幀率，超過 30 秒改採 15 FPS 智慧抽幀
const HIGH_FPS = 25; // 30 秒內預計抽幀速率
const LONG_CLIP_FPS = 15; // 31–60 秒預計抽幀速率，將骨架 JSON 壓在 2 MiB 與 1800 幀以內
const MAX_FRAMES = 1800; // 後端與 MotionClipSchema 允許的最大影格數
const MIN_HEIGHT_M = 0.5; // 身高上下限
const MAX_HEIGHT_M = 2.5;

// 單影格 3D 座標檢視用的代表關節點清單（索引對應 MediaPipe 33 點編號）
const KEY_LANDMARK_LABELS: ReadonlyArray<readonly [number, string]> = [
  [0, '鼻子 (0)'],
  [11, '左肩 (11)'],
  [12, '右肩 (12)'],
  [15, '左腕 (15)'],
  [16, '右腕 (16)'],
  [23, '左髖 (23)'],
  [24, '右髖 (24)'],
  [27, '左踝 (27)'],
  [28, '右踝 (28)'],
];

// 將秒數四捨五入到小數點後一位（0.1 秒），避免浮點數誤差
function roundToTenth(sec: number): number {
  return Math.round(sec * 10) / 10;
}

// 將秒數轉為「分:秒.十分之一秒」（例如 75.3 -> 01:15.3），方便閱讀長影片時間軸
function formatSeconds(sec: number): string {
  const totalTenths = Math.max(0, Math.round(sec * 10));
  const minutes = Math.floor(totalTenths / 600);
  const seconds = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

// 依裁切後的段落長度決定未來 MediaPipe 智慧抽幀的目標 FPS (段落 <= 30 秒回傳 25，超過 30 秒回傳 15)
function getSmartTargetFps(segmentDurationSec: number): number {
  return segmentDurationSec <= HIGH_FPS_THRESHOLD_SEC ? HIGH_FPS : LONG_CLIP_FPS;
}

export function MotionCapture({ onClipReady, onError }: MotionCaptureProps) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState<number | null>(null);
  const [clipName, setClipName] = useState('');
  const [heightInput, setHeightInput] = useState('1.70');
  const [localError, setLocalError] = useState('');

  // 影片裁切預處理相關狀態：起點、終點、目前播放秒數、是否正在試播所選段落、以及已確認匯入的段落資訊
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [isPreviewingSegment, setIsPreviewingSegment] = useState(false);
  const [confirmedSegment, setConfirmedSegment] = useState<PreparedVideoSegment | null>(null);
  // MediaPipe 單影格 33 點偵測狀態與偵測結果（用來在影片上疊畫 2D 骨架驗證）
  const [isDetectingFrame, setIsDetectingFrame] = useState(false);
  const [singleFramePose, setSingleFramePose] = useState<SingleFramePoseResult | null>(null);
  // 整段裁切影片逐幀辨識的執行中狀態、進度百分比（0～1）與完成後的 MotionClip 結果
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState(0);
  const [completedResult, setCompletedResult] = useState<NormalizedMotionResult | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const videoUrlRef = useRef<string | null>(null);
  // 供「取消辨識」按鈕或關閉視窗時安全中斷整段逐幀抽樣
  const extractAbortRef = useRef<AbortController | null>(null);
  // 單一裁切時間軸的容器參考與拖曳暫存（支援左右把手裁切、中間平移，以及拖曳播放線控制影片進度）
  const trimTrackRef = useRef<HTMLDivElement>(null);
  const trimDragRef = useRef<{
    mode: 'start' | 'end' | 'move' | 'playhead';
    originClientX: number;
    originStart: number;
    originEnd: number;
  } | null>(null);

  const replaceVideoUrl = (nextUrl: string | null) => {
    if (videoUrlRef.current) {
      URL.revokeObjectURL(videoUrlRef.current);
    }
    videoUrlRef.current = nextUrl;
    setVideoUrl(nextUrl);
  };

  // 元件卸載時釋放瀏覽器暫存的影片網址，避免佔用記憶體
  useEffect(() => {
    return () => {
      extractAbortRef.current?.abort();
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
      }
    };
  }, []);

  // 當單影格偵測結果更新或視窗尺寸改變時，重新將 2D 骨架疊畫到影片上方的 <canvas>
  useEffect(() => {
    const drawCurrentOverlay = () => {
      const canvas = overlayCanvasRef.current;
      const video = videoRef.current;
      if (!canvas || !video) return;
      drawPoseOverlay2D(canvas, video, singleFramePose ? singleFramePose.landmarks : null);
    };

    drawCurrentOverlay();
    window.addEventListener('resize', drawCurrentOverlay);
    return () => window.removeEventListener('resize', drawCurrentOverlay);
  }, [singleFramePose]);

  // 清除目前影片上方的 2D 骨架疊圖（切換影片、拖曳或開始播放時呼叫，避免舊骨架殘留）
  const clearPoseOverlay = () => {
    setSingleFramePose(null);
    if (overlayCanvasRef.current && videoRef.current) {
      drawPoseOverlay2D(overlayCanvasRef.current, videoRef.current, null);
    }
  };

  const reportError = (message: string) => {
    setLocalError(message);
    onError(message);
  };

  // 關閉視窗前先暫停影片播放，避免關掉 Modal 後背景還在繼續跑
  const handleClose = () => {
    extractAbortRef.current?.abort();
    videoRef.current?.pause();
    setIsPreviewingSegment(false);
    setIsExtracting(false);
    clearPoseOverlay();
    setOpen(false);
  };

  // 使用者挑選新影片時重置裁切區間與確認狀態（原片長度不限，僅留在本機瀏覽器處理）
  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (!selected) return;

    if (!selected.type.startsWith('video/')) {
      reportError('請選擇影片檔案（建議 MP4、WebM 或 MOV 格式）。');
      return;
    }

    setLocalError('');
    setFile(selected);
    setDurationSec(null);
    setTrimStartSec(0);
    setTrimEndSec(0);
    setCurrentTimeSec(0);
    setIsPreviewingSegment(false);
    setConfirmedSegment(null);
    clearPoseOverlay();
    // 預設以檔名（去掉副檔名）作為動作名稱
    setClipName(selected.name.replace(/\.[^.]+$/, '').slice(0, 100));
    replaceVideoUrl(URL.createObjectURL(selected));
  };

  // 影片 metadata 載入完成後取得總長度，並自動預設選取前 60 秒（或整段短片）作為初始裁切範圍
  const handleVideoLoaded = (duration: number) => {
    if (!Number.isFinite(duration) || duration <= 0) {
      reportError('無法讀取影片長度，請換一段影片或轉檔為 MP4 再試一次。');
      return;
    }
    const defaultEnd = Math.min(duration, MAX_DURATION_SEC);
    setDurationSec(duration);
    setTrimStartSec(0);
    setTrimEndSec(defaultEnd);
    setCurrentTimeSec(0);
    setIsPreviewingSegment(false);
    setConfirmedSegment(null);
    clearPoseOverlay();
    setLocalError('');
  };

  // 若正在試播所選段落，調整起迄點時先停止試播
  const stopSegmentPreview = () => {
    if (isPreviewingSegment) {
      videoRef.current?.pause();
      setIsPreviewingSegment(false);
    }
  };

  // 開始拖曳單一裁切軸的左把手（起點）、右把手（終點）、中間選取區（整體平移）或播放線（控制影片進度）
  const handleTrimPointerDown = (
    mode: 'start' | 'end' | 'move' | 'playhead',
    event: PointerEvent<HTMLDivElement>,
  ) => {
    if (durationSec === null) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    stopSegmentPreview();
    clearPoseOverlay();
    if (mode === 'playhead') {
      // 拖曳播放線時先暫停影片，避免播放進度與滑鼠拖曳互搶
      videoRef.current?.pause();
    } else {
      setLocalError('');
      setConfirmedSegment(null);
    }
    trimDragRef.current = {
      mode,
      originClientX: event.clientX,
      originStart: trimStartSec,
      originEnd: trimEndSec,
    };
  };

  // 拖曳過程依滑鼠／觸控移動距離換算秒數，即時更新播放位置或起終點並同步上方影片畫面
  const handleTrimPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = trimDragRef.current;
    const track = trimTrackRef.current;
    if (!drag || !track || durationSec === null || durationSec <= 0) return;
    event.stopPropagation();

    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;

    // 拖曳播放線：直接依照滑鼠在時間軸上的水平位置控制上方影片的目前秒數，不改變裁切起終點
    if (drag.mode === 'playhead') {
      const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      const targetSec = roundToTenth(ratio * durationSec);
      if (videoRef.current) {
        videoRef.current.currentTime = targetSec;
      }
      setCurrentTimeSec(targetSec);
      return;
    }

    const deltaSec = ((event.clientX - drag.originClientX) / rect.width) * durationSec;
    const minGap = Math.min(MIN_TRIM_DURATION_SEC, durationSec);

    if (drag.mode === 'start') {
      const maxStart = Math.max(0, drag.originEnd - minGap);
      const nextStart = roundToTenth(Math.min(Math.max(0, drag.originStart + deltaSec), maxStart));
      setTrimStartSec(nextStart);
      if (videoRef.current) {
        videoRef.current.currentTime = nextStart;
      }
      setCurrentTimeSec(nextStart);
      return;
    }

    if (drag.mode === 'end') {
      const minEnd = Math.min(durationSec, drag.originStart + minGap);
      const nextEnd = roundToTenth(
        Math.max(minEnd, Math.min(durationSec, drag.originEnd + deltaSec)),
      );
      setTrimEndSec(nextEnd);
      if (videoRef.current) {
        videoRef.current.currentTime = nextEnd;
      }
      setCurrentTimeSec(nextEnd);
      return;
    }

    // 拖曳中間選取框：保持所選長度不變，整體左右平移這段區間
    const span = drag.originEnd - drag.originStart;
    const maxStart = Math.max(0, durationSec - span);
    const nextStart = roundToTenth(Math.min(Math.max(0, drag.originStart + deltaSec), maxStart));
    const nextEnd = roundToTenth(Math.min(durationSec, nextStart + span));
    setTrimStartSec(nextStart);
    setTrimEndSec(nextEnd);
    if (videoRef.current) {
      videoRef.current.currentTime = nextStart;
    }
    setCurrentTimeSec(nextStart);
  };

  // 放開滑鼠／觸控時結束拖曳狀態
  const handleTrimPointerUp = () => {
    trimDragRef.current = null;
  };

  // 點擊時間軸空白處可直接跳轉影片播放位置，方便找想要裁切的瞬間
  const handleTrackSeek = (event: PointerEvent<HTMLDivElement>) => {
    const track = trimTrackRef.current;
    if (!track || durationSec === null || durationSec <= 0) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const targetSec = roundToTenth(ratio * durationSec);
    stopSegmentPreview();
    clearPoseOverlay();
    if (videoRef.current) {
      videoRef.current.currentTime = targetSec;
    }
    setCurrentTimeSec(targetSec);
  };

  // 鍵盤左右鍵微調起點、終點或播放線位置（一般按鍵 0.5 秒、搭配 Shift 精細微調 0.1 秒）
  const handleTrimHandleKeyDown = (
    target: 'start' | 'end' | 'playhead',
    event: KeyboardEvent<HTMLDivElement>,
  ) => {
    if (durationSec === null) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();

    const step = event.shiftKey ? 0.1 : 0.5;
    const delta = event.key === 'ArrowRight' ? step : -step;
    const minGap = Math.min(MIN_TRIM_DURATION_SEC, durationSec);

    stopSegmentPreview();
    clearPoseOverlay();

    if (target === 'playhead') {
      const nextTime = roundToTenth(Math.min(Math.max(0, currentTimeSec + delta), durationSec));
      if (videoRef.current) {
        videoRef.current.currentTime = nextTime;
      }
      setCurrentTimeSec(nextTime);
      return;
    }

    setLocalError('');
    setConfirmedSegment(null);

    if (target === 'start') {
      const nextStart = roundToTenth(
        Math.min(Math.max(0, trimStartSec + delta), Math.max(0, trimEndSec - minGap)),
      );
      setTrimStartSec(nextStart);
      if (videoRef.current) {
        videoRef.current.currentTime = nextStart;
      }
      setCurrentTimeSec(nextStart);
    } else {
      const nextEnd = roundToTenth(
        Math.max(
          Math.min(durationSec, trimStartSec + minGap),
          Math.min(durationSec, trimEndSec + delta),
        ),
      );
      setTrimEndSec(nextEnd);
      if (videoRef.current) {
        videoRef.current.currentTime = nextEnd;
      }
      setCurrentTimeSec(nextEnd);
    }
  };

  // 按下「目前畫面設為起點」：讀取影片當下秒數設為起點；若超過原終點則自動往後帶出一段 60 秒內區間
  const handleSetStartFromCurrent = () => {
    const video = videoRef.current;
    if (!video || durationSec === null) return;
    const minGap = Math.min(MIN_TRIM_DURATION_SEC, durationSec);
    const current = roundToTenth(Math.min(Math.max(video.currentTime, 0), durationSec));

    if (current > durationSec - minGap) {
      setLocalError('目前畫面太接近影片結尾，無法設為起點，請往前移動一點再試。');
      return;
    }

    stopSegmentPreview();
    setLocalError('');
    setConfirmedSegment(null);
    setTrimStartSec(current);
    // 若新起點已超過原本終點，自動將終點順延至新起點後最多 60 秒，方便在長影片後半段直接選段
    if (current + minGap > trimEndSec) {
      setTrimEndSec(Math.min(durationSec, roundToTenth(current + MAX_DURATION_SEC)));
    }
  };

  // 按下「目前畫面設為終點」：讀取影片當下秒數設為終點；若早於原起點則自動往前拉出一段 60 秒內區間
  const handleSetEndFromCurrent = () => {
    const video = videoRef.current;
    if (!video || durationSec === null) return;
    const minGap = Math.min(MIN_TRIM_DURATION_SEC, durationSec);
    const current = roundToTenth(Math.min(Math.max(video.currentTime, 0), durationSec));

    if (current < minGap) {
      setLocalError('目前畫面太接近影片開頭，無法設為終點，請往後移動一點再試。');
      return;
    }

    stopSegmentPreview();
    setLocalError('');
    setConfirmedSegment(null);
    setTrimEndSec(current);
    // 若新終點早於原本起點，自動把起點往前調整至最多 60 秒前
    if (current - minGap < trimStartSec) {
      setTrimStartSec(Math.max(0, roundToTenth(current - MAX_DURATION_SEC)));
    }
  };

  // 按下「試播所選段落」：從起點開始播放，或再次點擊暫停試播
  const handleTogglePreviewSegment = () => {
    const video = videoRef.current;
    if (!video || durationSec === null) return;

    if (isPreviewingSegment) {
      video.pause();
      setIsPreviewingSegment(false);
      return;
    }

    setLocalError('');
    video.currentTime = trimStartSec;
    setCurrentTimeSec(trimStartSec);
    setIsPreviewingSegment(true);
    void video.play().catch(() => {
      setIsPreviewingSegment(false);
      reportError('無法自動開始試播，請先點一下影片播放器後再試一次。');
    });
  };

  // 影片播放進度更新時同步顯示目前時間；若正在試播段落且播到終點，就自動暫停
  const handleVideoTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;

    if (isPreviewingSegment && video.currentTime >= trimEndSec) {
      video.pause();
      video.currentTime = trimEndSec;
      setCurrentTimeSec(trimEndSec);
      setIsPreviewingSegment(false);
      return;
    }
    setCurrentTimeSec(video.currentTime);
  };

  // 計算目前所選裁切段落的長度、預估抽幀 FPS 與預估影格數
  const selectedDurationSec =
    durationSec !== null ? Math.max(0, roundToTenth(trimEndSec - trimStartSec)) : 0;
  const targetFps = getSmartTargetFps(selectedDurationSec);
  const estimatedFrames =
    selectedDurationSec > 0
      ? Math.min(MAX_FRAMES, Math.max(1, Math.round(selectedDurationSec * targetFps)))
      : 0;

  const parsedHeight = Number(heightInput);
  const heightValid =
    Number.isFinite(parsedHeight) && parsedHeight >= MIN_HEIGHT_M && parsedHeight <= MAX_HEIGHT_M;
  const trimDurationValid =
    durationSec !== null && selectedDurationSec > 0 && selectedDurationSec <= MAX_DURATION_SEC;
  const nameValid = clipName.trim().length > 0 && clipName.trim().length <= 100;
  // 判斷目前是否已選取影片：未選片時停留在步驟 1（純上傳畫面），選片後進入步驟 2（裁切＋動作名稱與身高設定）
  const hasSelectedVideo = Boolean(file && videoUrl);
  const readyForImport = Boolean(
    file && trimDurationValid && heightValid && nameValid && !localError,
  );

  // 計算視覺區間條的起點百分比、寬度百分比與播放頭位置百分比
  const trimStartPercent =
    durationSec && durationSec > 0 ? Math.min(100, (trimStartSec / durationSec) * 100) : 0;
  const trimWidthPercent =
    durationSec && durationSec > 0
      ? Math.min(
          100 - trimStartPercent,
          (Math.max(0, trimEndSec - trimStartSec) / durationSec) * 100,
        )
      : 0;
  const playheadPercent =
    durationSec && durationSec > 0 ? Math.min(100, (currentTimeSec / durationSec) * 100) : 0;

  // 針對目前影片停留的畫面執行 MediaPipe 單影格 33 點偵測，並在影片上疊畫 2D 骨架驗證
  const handleDetectCurrentFrame = async () => {
    const video = videoRef.current;
    if (!video || isDetectingFrame) return;

    video.pause();
    setIsPreviewingSegment(false);
    setLocalError('');
    setIsDetectingFrame(true);

    try {
      const result = await detectSingleFramePose(video);
      if (!result) {
        clearPoseOverlay();
        setLocalError('目前畫面沒有偵測到完整舞者，請移動到舞者正面入鏡的畫面再試一次。');
        return;
      }
      setSingleFramePose(result);
    } catch (error) {
      clearPoseOverlay();
      const message =
        error instanceof Error && error.message
          ? error.message
          : '動作辨識模型載入失敗，請確認網路連線正常後再試一次。';
      reportError(message);
    } finally {
      setIsDetectingFrame(false);
    }
  };

  // 按下「開始辨識並加入素材庫」：逐幀執行 MediaPipe 辨識、正規化與驗證，完成後透過 onClipReady 寫入動作素材庫
  const handleConfirmImport = async () => {
    if (!file || !videoUrl || !readyForImport || isExtracting) return;
    videoRef.current?.pause();
    setIsPreviewingSegment(false);
    clearPoseOverlay();
    setLocalError('');
    setCompletedResult(null);

    const controller = new AbortController();
    extractAbortRef.current = controller;
    setIsExtracting(true);
    setExtractProgress(0);

    try {
      const normalized = await extractMotionClipFromSegment({
        videoUrl,
        clipName: clipName.trim(),
        referenceHeight: parsedHeight,
        startSec: trimStartSec,
        endSec: trimEndSec,
        signal: controller.signal,
        onProgress: (ratio) => setExtractProgress(ratio),
      });

      // 將通過 MotionClipSchema 驗證的真實動作交給主系統 App.tsx，寫入動作素材庫並提供組員 B 3D 舞台使用
      onClipReady(normalized.clip);
      setCompletedResult(normalized);
      setConfirmedSegment({
        fileName: file.name,
        clipName: normalized.clip.name,
        referenceHeight: normalized.clip.referenceHeight,
        startSec: trimStartSec,
        endSec: trimEndSec,
        durationSec: selectedDurationSec,
        targetFps,
        estimatedFrames,
      });
    } catch (error) {
      if (isAbortError(error)) {
        // 使用者主動取消辨識時不顯示紅字錯誤
        return;
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : '動作辨識失敗，請確認網路連線正常與舞者全身入鏡後再試一次。';
      reportError(message);
    } finally {
      if (extractAbortRef.current === controller) {
        extractAbortRef.current = null;
      }
      setIsExtracting(false);
    }
  };

  // 中途取消正在進行的整段影片辨識
  const handleCancelExtraction = () => {
    extractAbortRef.current?.abort();
  };

  // 匯出剛辨識完成的 MotionClip JSON 檔案（方便留存或直接交給組員測試）
  const handleDownloadClipJson = () => {
    if (!completedResult) return;
    const blob = new Blob([JSON.stringify(completedResult.clip, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${completedResult.clip.name}.motion.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <button
        type="button"
        className="full-button primary"
        style={{ marginTop: 12 }}
        onClick={() => setOpen(true)}
      >
        <Video size={14} />
        上傳舞蹈影片辨識
      </button>

      {open && (
        <div className="modal-backdrop">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="影片動作辨識"
            style={{
              // 步驟 1（尚未選片）採較精簡的 500px 寬度，步驟 2（裁切與設定）再展開為 680px
              width: hasSelectedVideo ? 680 : 500,
              maxWidth: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              background: 'var(--background)',
              borderRadius: 8,
              padding: 20,
              border: '1px solid var(--border)',
              boxShadow: '0 20px 60px var(--shadow-dialog)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>
                <Video size={15} />
                單人舞蹈影片辨識
              </h2>
              <button
                type="button"
                className="icon-button"
                aria-label="關閉視窗"
                onClick={handleClose}
              >
                <X size={16} />
              </button>
            </div>

            {/* 步驟指示列：讓使用者一眼看懂「步驟 1 上傳影片 → 步驟 2 裁切與基本設定」的流程 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11 }}>
              <span
                style={{
                  padding: '3px 8px',
                  borderRadius: 6,
                  background: !hasSelectedVideo ? 'var(--surface-selected)' : 'transparent',
                  color: !hasSelectedVideo ? 'var(--text-tab)' : 'var(--muted)',
                  border: `1px solid ${!hasSelectedVideo ? 'var(--border-selected)' : 'var(--border)'}`,
                  fontWeight: !hasSelectedVideo ? 600 : 400,
                }}
              >
                1. 上傳影片
              </span>
              <span className="muted">→</span>
              <span
                style={{
                  padding: '3px 8px',
                  borderRadius: 6,
                  background: hasSelectedVideo ? 'var(--surface-selected)' : 'transparent',
                  color: hasSelectedVideo ? 'var(--text-tab)' : 'var(--muted)',
                  border: `1px solid ${hasSelectedVideo ? 'var(--border-selected)' : 'var(--border)'}`,
                  fontWeight: hasSelectedVideo ? 600 : 400,
                }}
              >
                2. 裁切與基本設定
              </span>
            </div>

            {/* 隱藏的檔案選擇器放在兩步驟共用位置，讓步驟 1 上傳按鈕與步驟 2 更換影片按鈕都能觸發 */}
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              hidden
              onChange={handleFileChange}
            />

            {localError && (
              <div
                role="alert"
                style={{
                  background: 'var(--surface-error)',
                  color: 'var(--text-error)',
                  padding: '8px 12px',
                  borderRadius: 6,
                  fontSize: 12,
                }}
              >
                {localError}
              </div>
            )}

            {/* 步驟 1：尚未選擇影片時，只呈現簡潔的上傳影片入口，避免畫面過於複雜 */}
            {!hasSelectedVideo ? (
              <>
                <p className="muted" style={{ margin: 0 }}>
                  請選擇正面、全身入鏡的單人舞蹈影片（原片長度不限，下一步可裁切最長{' '}
                  {MAX_DURATION_SEC} 秒段落）。
                </p>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    width: '100%',
                    padding: '28px 16px',
                    borderRadius: 8,
                    border: '1px dashed var(--border-placeholder)',
                    background: 'var(--card)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 8,
                    whiteSpace: 'normal',
                  }}
                >
                  <Upload size={20} style={{ color: 'var(--accent)' }} />
                  <strong style={{ fontSize: 13 }}>選擇單人舞蹈影片</strong>
                  <small className="muted">支援 MP4 / WebM / MOV · 影片僅留在本機瀏覽器處理</small>
                </button>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
                  <button type="button" onClick={handleClose}>
                    關閉
                  </button>
                </div>
              </>
            ) : (
              /* 步驟 2：選完影片後，將影片預覽、裁切預處理、動作名稱與舞者參考身高整合在同一頁 */
              <>
                {/* 目前選取的影片列，提供隨時更換影片的入口 */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 6,
                    background: 'var(--panel)',
                    border: '1px solid var(--border)',
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: 12, overflowWrap: 'anywhere' }}>
                    目前影片：<strong>{file?.name}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    style={{ fontSize: 11, padding: '5px 8px' }}
                  >
                    <Upload size={13} />
                    更換影片
                  </button>
                </div>

                {videoUrl && (
                  <div
                    style={{
                      background: 'var(--stage)',
                      borderRadius: 6,
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                    }}
                  >
                    {/* 影片與 2D 骨架疊圖畫布共用的定位容器（畫布設 pointerEvents: none 不會擋住播放控制） */}
                    <div style={{ position: 'relative', width: '100%' }}>
                      <video
                        ref={videoRef}
                        src={videoUrl}
                        controls
                        playsInline
                        muted
                        onLoadedMetadata={(e) => handleVideoLoaded(e.currentTarget.duration)}
                        onTimeUpdate={handleVideoTimeUpdate}
                        onPlay={clearPoseOverlay}
                        onPause={() => setIsPreviewingSegment(false)}
                        onEnded={() => setIsPreviewingSegment(false)}
                        style={{ width: '100%', maxHeight: 300, display: 'block' }}
                      />
                      <canvas
                        ref={overlayCanvasRef}
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          inset: 0,
                          width: '100%',
                          height: '100%',
                          pointerEvents: 'none',
                        }}
                      />
                    </div>
                    {durationSec !== null && (
                      <div
                        style={{
                          width: '100%',
                          padding: '6px 10px',
                          fontSize: 11,
                          color: 'var(--text-stage-label)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span>
                          原片總長：{formatSeconds(durationSec)}（目前位置：
                          {formatSeconds(currentTimeSec)}）
                        </span>
                        <span>
                          {trimDurationValid
                            ? `✓ 已選 ${selectedDurationSec.toFixed(1)} 秒（上限 ${MAX_DURATION_SEC} 秒）`
                            : `✕ 已選 ${selectedDurationSec.toFixed(1)} 秒，超過 ${MAX_DURATION_SEC} 秒上限`}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* 影片載入完成後顯示裁切預處理面板 */}
                {durationSec !== null && (
                  <div
                    style={{
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: 12,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <strong
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12,
                        }}
                      >
                        <Scissors size={14} />
                        裁切預處理（上限 {MAX_DURATION_SEC} 秒）
                      </strong>
                      <span className="muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        所選段落：{formatSeconds(trimStartSec)} ～ {formatSeconds(trimEndSec)}（共{' '}
                        {selectedDurationSec.toFixed(1)} 秒）
                      </span>
                    </div>

                    {/* 參考 iPhone 影片裁切設計的單一時間軸：拖拉左右把手調整起終點，拖拉中間可整體平移 */}
                    <div
                      ref={trimTrackRef}
                      onPointerDown={handleTrackSeek}
                      style={{
                        position: 'relative',
                        height: 44,
                        borderRadius: 8,
                        background: 'var(--surface-track)',
                        border: '1px solid var(--border-track)',
                        overflow: 'hidden',
                        userSelect: 'none',
                        touchAction: 'none',
                        cursor: 'pointer',
                      }}
                    >
                      {/* 未選取區域的淡色遮罩（左側與右側），讓選中的裁切段落更醒目 */}
                      <div
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          top: 0,
                          bottom: 0,
                          left: 0,
                          width: `${trimStartPercent}%`,
                          background: 'var(--overlay)',
                          opacity: 0.35,
                          pointerEvents: 'none',
                        }}
                      />
                      <div
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          top: 0,
                          bottom: 0,
                          left: `${trimStartPercent + trimWidthPercent}%`,
                          right: 0,
                          background: 'var(--overlay)',
                          opacity: 0.35,
                          pointerEvents: 'none',
                        }}
                      />

                      {/* 可拖曳的目前播放位置指示線：擴大 16px 抓取範圍並加上頂部小圓頭，拖曳即可即時控制上方影片畫面 */}
                      <div
                        role="slider"
                        tabIndex={0}
                        aria-label="影片播放位置"
                        aria-valuemin={0}
                        aria-valuemax={durationSec}
                        aria-valuenow={currentTimeSec}
                        aria-valuetext={formatSeconds(currentTimeSec)}
                        onPointerDown={(e) => handleTrimPointerDown('playhead', e)}
                        onPointerMove={handleTrimPointerMove}
                        onPointerUp={handleTrimPointerUp}
                        onPointerCancel={handleTrimPointerUp}
                        onKeyDown={(e) => handleTrimHandleKeyDown('playhead', e)}
                        title="拖曳控制上方影片播放位置"
                        style={{
                          position: 'absolute',
                          top: 0,
                          bottom: 0,
                          left: `${playheadPercent}%`,
                          width: 16,
                          transform: 'translateX(-50%)',
                          zIndex: 2,
                          cursor: 'ew-resize',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                        }}
                      >
                        <span
                          aria-hidden="true"
                          style={{
                            width: 8,
                            height: 6,
                            borderRadius: '0 0 3px 3px',
                            background: 'var(--text)',
                            flex: 'none',
                          }}
                        />
                        <span
                          aria-hidden="true"
                          style={{
                            width: 2,
                            flex: 1,
                            background: 'var(--text)',
                          }}
                        />
                      </div>

                      {/* 選取中的段落框（上下粗邊＋左右可拖曳把手，拖中間可整體平移段落） */}
                      <div
                        onPointerDown={(e) => handleTrimPointerDown('move', e)}
                        onPointerMove={handleTrimPointerMove}
                        onPointerUp={handleTrimPointerUp}
                        onPointerCancel={handleTrimPointerUp}
                        title="拖曳中間可平移整段區間"
                        style={{
                          position: 'absolute',
                          top: 0,
                          bottom: 0,
                          left: `${trimStartPercent}%`,
                          width: `${trimWidthPercent}%`,
                          minWidth: 28,
                          borderTop: `3px solid ${trimDurationValid ? 'var(--accent)' : 'var(--warning)'}`,
                          borderBottom: `3px solid ${trimDurationValid ? 'var(--accent)' : 'var(--warning)'}`,
                          background: 'var(--surface-selected)',
                          cursor: 'grab',
                        }}
                      >
                        {/* 左側起點把手 */}
                        <div
                          role="slider"
                          tabIndex={0}
                          aria-label="裁切起點時間"
                          aria-valuemin={0}
                          aria-valuemax={durationSec}
                          aria-valuenow={trimStartSec}
                          aria-valuetext={formatSeconds(trimStartSec)}
                          onPointerDown={(e) => handleTrimPointerDown('start', e)}
                          onPointerMove={handleTrimPointerMove}
                          onPointerUp={handleTrimPointerUp}
                          onPointerCancel={handleTrimPointerUp}
                          onKeyDown={(e) => handleTrimHandleKeyDown('start', e)}
                          title="拖曳調整起點"
                          style={{
                            position: 'absolute',
                            top: -3,
                            bottom: -3,
                            left: 0,
                            width: 14,
                            background: trimDurationValid ? 'var(--accent)' : 'var(--warning)',
                            borderRadius: '6px 0 0 6px',
                            cursor: 'ew-resize',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            zIndex: 3,
                          }}
                        >
                          <span
                            aria-hidden="true"
                            style={{
                              width: 2,
                              height: 16,
                              borderRadius: 2,
                              background: 'var(--card)',
                            }}
                          />
                        </div>

                        {/* 右側終點把手 */}
                        <div
                          role="slider"
                          tabIndex={0}
                          aria-label="裁切終點時間"
                          aria-valuemin={0}
                          aria-valuemax={durationSec}
                          aria-valuenow={trimEndSec}
                          aria-valuetext={formatSeconds(trimEndSec)}
                          onPointerDown={(e) => handleTrimPointerDown('end', e)}
                          onPointerMove={handleTrimPointerMove}
                          onPointerUp={handleTrimPointerUp}
                          onPointerCancel={handleTrimPointerUp}
                          onKeyDown={(e) => handleTrimHandleKeyDown('end', e)}
                          title="拖曳調整終點"
                          style={{
                            position: 'absolute',
                            top: -3,
                            bottom: -3,
                            right: 0,
                            width: 14,
                            background: trimDurationValid ? 'var(--accent)' : 'var(--warning)',
                            borderRadius: '0 6px 6px 0',
                            cursor: 'ew-resize',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            zIndex: 3,
                          }}
                        >
                          <span
                            aria-hidden="true"
                            style={{
                              width: 2,
                              height: 16,
                              borderRadius: 2,
                              background: 'var(--card)',
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* 單一裁切軸下方的起迄時間顯示列 */}
                    <div
                      className="muted"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontVariantNumeric: 'tabular-nums',
                        fontSize: 11,
                      }}
                    >
                      <span>起點：{formatSeconds(trimStartSec)}</span>
                      <span>拖曳左右把手裁切 · 拖曳播放線預覽 · 拖曳中間平移</span>
                      <span>終點：{formatSeconds(trimEndSec)}</span>
                    </div>

                    {/* 快速設定起終點與試播所選段落的操作列 */}
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" onClick={handleSetStartFromCurrent}>
                        <Flag size={13} />
                        目前畫面設為起點
                      </button>
                      <button type="button" onClick={handleSetEndFromCurrent}>
                        <Flag size={13} />
                        目前畫面設為終點
                      </button>
                      <button
                        type="button"
                        onClick={handleTogglePreviewSegment}
                        disabled={selectedDurationSec <= 0}
                      >
                        {isPreviewingSegment ? <Pause size={13} /> : <Play size={13} />}
                        {isPreviewingSegment ? '暫停試播' : '試播所選段落'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDetectCurrentFrame()}
                        disabled={isDetectingFrame}
                      >
                        <Scan size={13} />
                        {isDetectingFrame ? '偵測中…' : '偵測目前畫面'}
                      </button>
                    </div>

                    {/* 單影格 33 點偵測完成後的狀態列與可展開 3D 座標確認表 */}
                    {singleFramePose && (
                      <div
                        style={{
                          background: 'var(--card)',
                          border: '1px solid var(--border)',
                          borderRadius: 6,
                          padding: '8px 10px',
                          fontSize: 11,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <span>
                            ✓ 已偵測到舞者姿勢（{formatSeconds(singleFramePose.timeSec)}，33 點中有{' '}
                            {singleFramePose.visibleCount} 點清晰可見
                            {singleFramePose.hipValid ? '' : ' · 髖部可見度偏低'}）
                          </span>
                          <button
                            type="button"
                            onClick={clearPoseOverlay}
                            style={{ fontSize: 10, padding: '3px 7px' }}
                          >
                            清除骨架
                          </button>
                        </div>

                        <details>
                          <summary className="muted" style={{ cursor: 'pointer' }}>
                            展開查看 MediaPipe 3D 關節座標（確認用）
                          </summary>
                          <div
                            style={{
                              marginTop: 6,
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))',
                              gap: 4,
                              fontVariantNumeric: 'tabular-nums',
                              fontSize: 10,
                            }}
                          >
                            {KEY_LANDMARK_LABELS.map(([index, label]) => {
                              const point = singleFramePose.worldLandmarks[index];
                              if (!point) return null;
                              return (
                                <div
                                  key={index}
                                  style={{
                                    padding: '4px 6px',
                                    borderRadius: 4,
                                    background: 'var(--background)',
                                    border: '1px solid var(--border)',
                                  }}
                                >
                                  <strong>{label}</strong>
                                  <div className="muted">
                                    x: {point.x.toFixed(2)} · y: {point.y.toFixed(2)} · z:{' '}
                                    {point.z.toFixed(2)}
                                  </div>
                                  <div className="muted">
                                    可見度：{(point.visibility * 100).toFixed(0)}%
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </details>
                      </div>
                    )}

                    {/* 只顯示對使用者有意義的段落長度檢查結果，不露出內部技術參數 */}
                    {!trimDurationValid && (
                      <small role="alert" style={{ color: 'var(--text-error)', display: 'block' }}>
                        ✕ 所選段落長度為 {selectedDurationSec.toFixed(1)} 秒，超過{' '}
                        {MAX_DURATION_SEC} 秒上限，請拖曳左右把手縮短區間。
                      </small>
                    )}
                  </div>
                )}

                {/* 動作名稱與舞者參考身高設定（與裁切預處理整合在同一頁，未知身高可沿用預設 1.70 公尺） */}
                <div className="field-grid">
                  <label className="field" style={{ marginBottom: 0 }}>
                    <span>動作名稱</span>
                    <input
                      type="text"
                      maxLength={100}
                      placeholder="例如：副歌第一個八拍"
                      value={clipName}
                      onChange={(e) => {
                        setClipName(e.target.value);
                        setConfirmedSegment(null);
                      }}
                    />
                  </label>

                  <label className="field" style={{ marginBottom: 0 }}>
                    <span>舞者參考身高（公尺，預設 1.70）</span>
                    <input
                      type="number"
                      step="0.01"
                      min={MIN_HEIGHT_M}
                      max={MAX_HEIGHT_M}
                      value={heightInput}
                      onChange={(e) => {
                        setHeightInput(e.target.value);
                        setConfirmedSegment(null);
                      }}
                    />
                  </label>
                </div>

                <small className="muted" style={{ marginTop: -6 }}>
                  參考身高用於 3D 舞台依每位舞者真實身高縮放骨架比例；若不確定可先沿用預設 1.70
                  公尺。
                </small>

                {!nameValid && (
                  <small role="alert" style={{ color: 'var(--text-error)' }}>
                    請輸入動作名稱（1 至 100 字）。
                  </small>
                )}

                {!heightValid && (
                  <small role="alert" style={{ color: 'var(--text-error)' }}>
                    請輸入介於 {MIN_HEIGHT_M} 至 {MAX_HEIGHT_M} 公尺之間的身高（例如 1.65）。
                  </small>
                )}

                {/* 整段影片逐幀辨識進度條 */}
                {isExtracting && (
                  <div
                    role="status"
                    style={{
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      fontSize: 12,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <strong>正在辨識舞蹈動作，請稍候…</strong>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {Math.round(extractProgress * 100)}%
                      </span>
                    </div>
                    <div
                      aria-hidden="true"
                      style={{
                        height: 8,
                        borderRadius: 6,
                        background: 'var(--surface-track)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.round(extractProgress * 100)}%`,
                          background: 'var(--accent)',
                          transition: 'width 0.15s',
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* 辨識完成並成功寫入動作素材庫後的確認卡與 JSON 下載入口 */}
                {confirmedSegment && completedResult && !isExtracting && (
                  <div
                    role="status"
                    style={{
                      background: 'var(--surface-database)',
                      color: 'var(--text-database)',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: '10px 12px',
                      fontSize: 12,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <CheckCircle2 size={14} />
                        已完成辨識並加入動作素材庫：「{confirmedSegment.clipName}」
                      </strong>
                      <button
                        type="button"
                        onClick={handleDownloadClipJson}
                        style={{ fontSize: 11, padding: '4px 8px', background: 'var(--card)' }}
                      >
                        <Download size={12} />
                        匯出動作 JSON
                      </button>
                    </div>
                    <span>
                      段落時間：{formatSeconds(confirmedSegment.startSec)} ～{' '}
                      {formatSeconds(confirmedSegment.endSec)}（共{' '}
                      {confirmedSegment.durationSec.toFixed(1)} 秒） · 參考身高：
                      {confirmedSegment.referenceHeight.toFixed(2)} 公尺
                    </span>
                    {completedResult.stats.skippedHipMissing +
                      completedResult.stats.skippedProlongedOcclusion >
                      0 && (
                      <small>
                        提示：影片中有部分遮擋或移出鏡頭的畫面已自動略過，以維持動作平滑。
                      </small>
                    )}
                    {/* 2D 骨架回放預覽器：直接讀取輸出的 MotionClip JSON 播放，讓使用者即時確認動作效果 */}
                    <SkeletonPreview key={completedResult.clip.id} clip={completedResult.clip} />
                    <small>
                      現在可關閉視窗，在右側「舞者屬性 → 動作素材」將這段動作套用到舞台舞者身上。
                    </small>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                  {isExtracting ? (
                    <button type="button" onClick={handleCancelExtraction}>
                      取消辨識
                    </button>
                  ) : (
                    <button type="button" onClick={handleClose}>
                      關閉
                    </button>
                  )}
                  <button
                    type="button"
                    className="primary"
                    disabled={!readyForImport || isExtracting}
                    onClick={() => void handleConfirmImport()}
                  >
                    {isExtracting
                      ? `辨識中 ${Math.round(extractProgress * 100)}%…`
                      : durationSec === null
                        ? '載入影片資訊中…'
                        : '開始辨識並加入素材庫'}
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
