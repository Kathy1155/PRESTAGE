import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Landmark, NormalizedLandmark } from '@mediapipe/tasks-vision';

// MediaPipe 官方預訓練的單人姿態辨識模型（Full 版本）
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

// MediaPipe 33 個身體關鍵點的骨架連線表（對應臉部、軀幹、雙臂與雙腿，與組員 B 3D 骨架一致）
export const POSE_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 7],
  [0, 8],
  [7, 9],
  [8, 10],
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [27, 29],
  [27, 31],
  [29, 31],
  [24, 26],
  [26, 28],
  [28, 30],
  [28, 32],
  [30, 32],
];

// 單一影格偵測後的回傳資料結構
export interface SingleFramePoseResult {
  timeSec: number;
  // 影像平面正規化座標（0～1），僅用於在影片上方繪製 2D 骨架疊圖檢查
  landmarks: NormalizedLandmark[];
  // 真實世界 3D 座標（單位：公尺），後續會做座標轉換與髖部歸零輸出為 MotionClip
  worldLandmarks: Landmark[];
  // 33 點之中 visibility >= 0.5 的清晰點數
  visibleCount: number;
  // 左右髖部（索引 23、24）是否皆清晰可見（符合規格書要求）
  hipValid: boolean;
}

// 儲存共用中的單影格模式偵測器，避免每次點擊測試都重複下載與初始化模型
let imageLandmarkerPromise: Promise<PoseLandmarker> | null = null;

// 建立指定模式（IMAGE 單影格 / VIDEO 逐幀）的 PoseLandmarker，優先嘗試 GPU 失敗則自動改用 CPU
export async function createPoseLandmarker(
  runningMode: 'IMAGE' | 'VIDEO',
): Promise<PoseLandmarker> {
  // 不傳入 basePath 時，會自動從對應 @mediapipe/tasks-vision@1.5.0 的官方 WASM 路徑載入
  const vision = await FilesetResolver.forVisionTasks();

  const buildWithDelegate = (delegate: 'GPU' | 'CPU') =>
    PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: POSE_MODEL_URL,
        delegate,
      },
      runningMode,
      numPoses: 1, // 初賽 MVP 專注單人舞蹈影片
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
      outputSegmentationMasks: false,
    });

  try {
    return await buildWithDelegate('GPU');
  } catch {
    // 部分裝置或瀏覽器 WebGL 環境不支援 GPU delegate 時，自動降級為 CPU 確保穩定執行
    return await buildWithDelegate('CPU');
  }
}

// 取得（或首次初始化）單影格模式專用的 PoseLandmarker
function getImagePoseLandmarker(): Promise<PoseLandmarker> {
  if (!imageLandmarkerPromise) {
    imageLandmarkerPromise = createPoseLandmarker('IMAGE').catch((error) => {
      // 初始化失敗時清空快取，讓使用者排除網路問題後可以直接重試
      imageLandmarkerPromise = null;
      throw error;
    });
  }
  return imageLandmarkerPromise;
}

// 針對目前暫停或播放中的 <video> 單一影格執行 33 點姿態偵測
export async function detectSingleFramePose(
  video: HTMLVideoElement,
): Promise<SingleFramePoseResult | null> {
  if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    throw new Error('影片畫面尚未載入完成，請稍候再試一次。');
  }

  const landmarker = await getImagePoseLandmarker();
  const result = landmarker.detect(video);
  const landmarks = result.landmarks[0];
  const worldLandmarks = result.worldLandmarks[0];

  // 若畫面中沒有偵測到完整 33 點人體姿勢，回傳 null 讓介面給出友善提示
  if (!landmarks || !worldLandmarks || landmarks.length !== 33 || worldLandmarks.length !== 33) {
    return null;
  }

  const visibleCount = worldLandmarks.filter((point) => point.visibility >= 0.5).length;
  const leftHip = worldLandmarks[23];
  const rightHip = worldLandmarks[24];
  const hipValid = Boolean(
    leftHip && rightHip && leftHip.visibility >= 0.5 && rightHip.visibility >= 0.5,
  );

  return {
    timeSec: video.currentTime,
    landmarks,
    worldLandmarks,
    visibleCount,
    hipValid,
  };
}

// 計算影片在容器內保持原比例縮放（contain）後的實際顯示矩形，避免直式或橫式影片的疊圖錯位
function computeContainedRect(
  boxWidth: number,
  boxHeight: number,
  videoWidth: number,
  videoHeight: number,
) {
  const videoAspect = videoWidth / videoHeight;
  const boxAspect = boxWidth / boxHeight;

  if (videoAspect > boxAspect) {
    const drawWidth = boxWidth;
    const drawHeight = boxWidth / videoAspect;
    return {
      offsetX: 0,
      offsetY: (boxHeight - drawHeight) / 2,
      drawWidth,
      drawHeight,
    };
  }

  const drawHeight = boxHeight;
  const drawWidth = boxHeight * videoAspect;
  return {
    offsetX: (boxWidth - drawWidth) / 2,
    offsetY: 0,
    drawWidth,
    drawHeight,
  };
}

// 將偵測到的 33 點 2D 骨架繪製在影片上方的透明 <canvas>（所有顏色皆讀取專案 CSS Variables）
export function drawPoseOverlay2D(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  landmarks: NormalizedLandmark[] | null,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const boxWidth = video.clientWidth;
  const boxHeight = video.clientHeight;
  if (boxWidth <= 0 || boxHeight <= 0) return;

  // 依照裝置像素倍率設定 canvas 解析度，讓 Retina 螢幕上的骨架線條清晰不模糊
  const dpr = window.devicePixelRatio || 1;
  const targetWidth = Math.round(boxWidth * dpr);
  const targetHeight = Math.round(boxHeight * dpr);
  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, boxWidth, boxHeight);

  if (!landmarks || landmarks.length !== 33 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return;
  }

  const { offsetX, offsetY, drawWidth, drawHeight } = computeContainedRect(
    boxWidth,
    boxHeight,
    video.videoWidth,
    video.videoHeight,
  );

  // 從根元素讀取專案設計系統的 CSS Variables 色彩，不寫死色碼
  const rootStyles = getComputedStyle(document.documentElement);
  const boneColor = rootStyles.getPropertyValue('--marker-ring').trim();
  const goodJointColor = rootStyles.getPropertyValue('--success').trim();
  const lowJointColor = rootStyles.getPropertyValue('--warning').trim();
  const strokeColor = rootStyles.getPropertyValue('--card').trim();

  const toCanvasPoint = (lm: NormalizedLandmark) => ({
    x: offsetX + lm.x * drawWidth,
    y: offsetY + lm.y * drawHeight,
  });

  // 先畫骨架連線
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.strokeStyle = boneColor;
  for (const [startIdx, endIdx] of POSE_CONNECTIONS) {
    const start = landmarks[startIdx];
    const end = landmarks[endIdx];
    if (!start || !end) continue;
    // 兩端點至少有一定可見度才連線，避免誤畫雜訊線
    if (start.visibility < 0.25 || end.visibility < 0.25) continue;

    const p1 = toCanvasPoint(start);
    const p2 = toCanvasPoint(end);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  // 再畫 33 個關節圓點（清晰點以成功色標示，低可信度點以提醒色標示）
  for (const lm of landmarks) {
    const point = toCanvasPoint(lm);
    ctx.beginPath();
    ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = lm.visibility >= 0.5 ? goodJointColor : lowJointColor;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();
  }
}
