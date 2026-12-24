# 系統架構

採 npm workspaces 模組化單體。瀏覽器維護暫時編排資料，使用者明確儲存時才呼叫 API；播放、拖曳與欄位修改不直接寫入資料庫。

```mermaid
flowchart LR
  A[MotionCapture A] --> M[MotionClip]
  M --> UI[React 共用 Project 狀態]
  C[AI / 語音 C] --> V[Zod AICommand 驗證]
  UI --> E[純函式編排引擎 D]
  V --> E
  E --> UI
  UI --> B[StageViewer B / 目前 2D]
  UI --> API[Express API D]
  API --> R[Repository 介面]
  R --> MEM[Mock 記憶體]
  R --> P[Prisma 6.19]
  P --> DB[Supabase PostgreSQL]
  API -.未來.-> S[StorageProvider 私人檔案]
```

shared 只含平台中立 schema、型別、座標規則與合成資料，建置為 dist ESM；前後端皆讀同一套 exports。開發時先 build，再並行 tsc watch、tsx watch（包含 shared/dist）及 Vite。正式 build 依序 shared → backend → frontend，後端輸出 dist/src/server.js。

前端 App 負責 React 狀態、使用者儲存意圖與模組組裝；engine/commands.ts 不依賴 React 或 Repository，複製輸入後執行整批指令，最後再驗證完整狀態。資料格式錯誤、舞者／素材不存在或越界都不提交任何部分狀態。

後端 route 驗證傳入資料，projects/service 驗證工作空間中的素材，Repository 負責資料存取與版本交換。Prisma updateMany 以 expectedVersion 條件遞增版本，和專案名稱／updatedAt 更新同一交易；競爭更新回 409。測試 Repository 用記憶體複製避免別名修改。

未設定 .env 時預設 mock 明示沒有資料庫；此電腦已明確設定 database 並完成真實持久化驗收；其他環境的 database 仍需明確設定，連線失敗不自動降級。固定開發身分與工作空間，不從請求取得租戶 ID，database 模式會檢查會員關聯。這仍不是正式認證：後端只聽 127.0.0.1 並限制來源與 Host，禁止對外部署。正式上線前需 Supabase Auth 驗證、租戶授權、資料庫最小權限、流量限制與監控。

AI 與語音路由目前回 501；之後 SDK 只放後端。AI 回傳結構化命令，不接收 SQL／程式碼或直接寫庫。StorageProvider 是檔案擴充介面，目前沒有雲端上傳實作。ProjectVersion 只保留歷史結構，不在每次編輯自動建立版本。
