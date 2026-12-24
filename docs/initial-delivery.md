# 初始架構交付與驗收紀錄

## 1. 實際完成

完成 npm workspaces、前後端及 shared 建置／監看、嚴格型別與 Zod 契約、七個 Prisma Models、SQL 初始遷移、Repository 介面與兩種實作、API、D 的純函式引擎、莫蘭迪 2D 工作區、模組交接介面及全部指定文件。沒有替 A／B／C 完成真實辨識、3D、AI 或語音服務。

## 2. 專案位置與目錄

所有開發位於 `D:\Projects\PRESTAGE`，直接使用既有 Git，不建立巢狀 PRESTAGE。根目錄有 frontend、backend、shared、scripts、docs；詳細子目錄見 README。原始另一個工作目錄未修改。

## 3. 實際工具與技術版本

| 工具                              | 安裝版本                            |
| --------------------------------- | ----------------------------------- |
| Node.js / npm / Git               | 22.24.0 / 10.9.9 / 2.51.1.windows.1 |
| TypeScript / React                | 5.9.3 / 19.3.1                      |
| Vite / Tailwind CSS / Lucide      | 8.4.6 / 4.3.5 / 0.468.0             |
| Three.js / MediaPipe Tasks Vision | 0.181.2 / 1.5.0                     |
| Express / Prisma Client 與 CLI    | 5.3.0 / 6.19.3                      |
| OpenAI SDK / Zod                  | 6.49.0 / 4.6.7                      |
| Vitest / ESLint / Prettier        | 5.1.2 / 10.17.0 / 3.10.3            |

以 package-lock.json 為實際可重現來源。Vite 在 overrides 統一，避免 Vitest 與外掛解析成不同 major 的型別。Prisma 6 的 config 相依透過 overrides 使用 deepmerge-ts 8.0.0、effect 3.22.1 修正版；已驗證 generate、validate 與離線 migrate diff 可執行。升級 Prisma 時須一起重新評估這兩個 override。

## 4. 啟動方式

一般環境執行 `npm install`、`npm run dev`。此電腦原有全域 npm 的 minizlib 載入損壞，實際安裝與驗收使用同版官方 npm 的專案內副本：

```powershell
cd D:\Projects\PRESTAGE
node .local-tools/package/bin/npm-cli.js install
node .local-tools/package/bin/npm-cli.js run dev
```

前端 http://127.0.0.1:5173，後端 http://127.0.0.1:3001。Ctrl+C 停止。未修改全域 npm；此工具環境問題仍需使用替代指令或由使用者另行修復。

## 5. 驗證範圍與結果

已完成乾淨安裝、完整建置、型別檢查、lint、格式檢查、離線 Schema 驗證及 4 個測試檔共 21 項測試。npm audit 為 0 項弱點。對應指令是 build、typecheck、lint、format:check、db:validate、test；此電腦使用上方本機 npm CLI 執行同一批 npm scripts。

單元及 API 合約驗證包含：11 人隊形、骨架鏡像與素材不變、無效批次不造成部分修改、舞台邊界、人數與素材參照、時間差、JSON 還原、專案 CRUD、跨工作空間拒絕、並發版本衝突、素材 ID 衝突、大小限制、來源限制及 AI／語音 501。

瀏覽器實測確認工作區載入、身高變更、前排兩側鏡像、舞者新增／刪除、Mock API 儲存、重新開啟保留修改與版本 2。1280×720 下時間軸位於工作區內，無瀏覽器程式錯誤。這不是完整跨瀏覽器端到端測試。後續已完成真實 PostgreSQL 驗收，詳見 [資料庫初始化紀錄](database-initialization.md)。

## 6–8. 資料庫完成程度與環境變數

Schema、離線 migration.sql、Client、受保護 Seed、唯讀檢查及安全遷移啟動器皆已建立。**使用者已設定本機 backend/.env，並確認 prestage-dev。首次遷移、Seed（含防重複重跑）、真實 API 與重啟持久化驗收皆已完成。**

使用者自行在本機填入 DATABASE_URL 與 DIRECT_URL（Session pooler 5432 可相同），PORT=3001；OPENAI_API_KEY 目前可留白，範例 DATA_MODE 預設 mock；此電腦目前 DATA_MODE=database、ALLOW_DEV_SEED=no。真實操作前請閱讀 database.md 並確認目標；不得將密碼或完整 URI 貼進聊天。db:deploy 不轉送可能含連線資訊的 Prisma 原始輸出。

## 9. 目前可操作功能

新建、儲存、開啟、JSON 匯入匯出、舞者新增／刪除／身高／站位／面向、舞台與評審參數、多排對稱隊形、素材分配／鏡像旗標／時間差、2D 選取與點位移動、播放時鐘與時間軸、JSON 指令執行。所有手動及指令操作共用狀態與引擎。資料庫未設定時畫面明示 Mock；重啟後端會清空，可用 JSON 保留成果。

## 10–11. 未完成與各成員下一步

A：從 MotionCaptureInput／CaptureMotion／MotionCaptureProps 開始影片與攝影機辨識，輸出驗證過的 MotionClip。B：以 StageViewerProps 和合成資料替換 2D 為 Three.js，實作骨架動畫、鏡像／時間差、正側俯視與評審視角。C：實作 ParseChoreography、後端 AI／語音路由與多輪對話，輸出 AICommand[] 供 D 驗證執行。這些可獨立開發，不需等待其他成員。

正式認證、會員權限 UI、私人 Storage、歷史版本介面、多人協作與商業服務尚未實作；初期不對外部署。

## 12–14. Git、確認事項與後續建議

目前仍在 main，新增檔案尚未提交；origin 保持既有 Kathy1155/PRESTAGE。未 commit、push、建立遠端分支、修改 GitHub 設定或加入開源授權。

真實資料庫目標、首次遷移與 Seed 已獲確認並完成；後續新遷移、Seed 與 GitHub 操作仍須另行授權。之後由 D 檢閱本機骨架，決定提交與 develop／功能分支建立流程。已驗證資料庫建立→修改→重開→衝突及程序重啟持久化，接下來讓 A／B／C 依交接規格並行開發，最後整合 11 人完整展示流程。
