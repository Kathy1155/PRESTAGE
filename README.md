# PRESTAGE

AI 智慧團舞編排與 3D 舞台預演系統，Coding 101 軟體系統開發競賽作品。從實際帶團與舞蹈比賽經驗出發，讓編舞者在團員到齊前，依舞者身高、隊形與舞台尺寸預覽表演配置。

三大核心方向為單人影片骨架辨識、3D 舞台與多視角預演、AI 文字及語音協作編舞。目前版本優先完成共同架構及 D 的編排功能；A、B、C 的真實辨識、動畫及外部 AI 服務尚未實作。

## 安裝與啟動

專案位置為 `D:\Projects\PRESTAGE`，直接在此根目錄操作，不要另建巢狀專案或重新初始化 Git。

環境統一為 Node.js **22.24.0**、npm **10.9.9**，以 `.nvmrc`、`engines` 與 `package-lock.json` 管理。前端採 React、Vite、Tailwind CSS 4、Lucide；後端採 Express 5、Prisma **6.19.3** 與 PostgreSQL；共用 TypeScript、Zod、Vitest、ESLint、Prettier。Three.js、MediaPipe Tasks Vision 與 OpenAI SDK 已列為對應模組的依賴。

```powershell
npm install
npm run dev
```

前端開啟 [http://127.0.0.1:5173](http://127.0.0.1:5173)，後端為 [http://127.0.0.1:3001/api/health](http://127.0.0.1:3001/api/health)。Vite 透過 `/api` proxy 存取後端。兩者僅綁定本機，不得對外公開未完成認證的 API。按 Ctrl+C 停止。

本機原有 npm 的 `minizlib` 依賴載入失敗。為不修改全域環境，已在忽略目錄 `.local-tools/package` 放入官方同版 npm，不加入正式依賴。若一般 `npm` 指令仍失敗，可使用：

```powershell
# 首次安裝失敗時（此工作資料夾已有下載的副本）
node .local-tools/package/bin/npm-cli.js install
# 安裝完成後可改用專案內 npm 執行所有指令
node .local-tools/package/bin/npm-cli.js run dev
node .local-tools/package/bin/npm-cli.js run build
```

這是此電腦的工具環境問題，不是專案功能；新組員 npm 正常時直接使用標準指令即可。工具副本不納入 Git。

## 現有功能

- 11 位合成舞者、不同身高、前 4／中 3／後 4 測試隊形。
- 新建專案、舞者新增刪除、身高／位置／面向編輯、舞台與評審參數。
- 自訂每排人數及間距，自動對稱排列；舞者越界或人數不符會整批拒絕。
- 可操作 2D 俯視圖：選取舞者後點擊舞台移位。
- 動作分配、鏡像旗標、時間差、播放時鐘與時間軸拖曳。2D 不播放骨架動畫。
- 結構化 JSON 指令及明確標示的測試快捷鍵，與手動操作共用同一個引擎。
- 透過 API 儲存、列出、重新開啟專案，具有樂觀鎖版本檢查；API 亦提供重新命名及刪除。
- 完整 JSON 匯出及匯入為新專案，驗證格式及短素材完整性。

**此電腦已初始化 prestage-dev，目前使用真實 PostgreSQL（DATA_MODE=database），並已驗證跨後端重啟保留資料。** 新組員未設定 .env 時仍預設為 Mock；Mock 後端重啟會清空。 JSON 匯出可保留本機成果；Mock 不等同真實資料庫儲存。沒有後端時仍能本機編輯及匯出，但不能儲存至 API。

## 工作區與團隊

```text
frontend/src/
  motion/       A：MotionCapture 入口
  stage/        B：StageViewer；目前為 D 的 2D 預覽
  assistant/    C：AIAssistant 與結構化指令測試入口
  engine/       D：純函式編排引擎、時間差規則
  project/      D：API、JSON 匯入匯出
  components/   共用表單元件
  mocks/        合成測試資料入口
  styles/       莫蘭迪設計變數與版面
backend/
  prisma/       Schema、初始 SQL 遷移、受保護的 Seed
  src/database/ Repository 介面、Prisma 與記憶體實作
  src/modules/  auth、workspaces、projects、motions、storage、ai、speech
  src/routes/   API 路由
  src/middleware/ 輸入錯誤與安全例外處理
  scripts/      離線 Schema 驗證及唯讀連線檢查
shared/src/     無平台相依的 TypeScript、Zod、合成資料
docs/          架構、資料、資料庫、設計、團隊、開發與 API 文件
```

`shared` 先建置為 ESM 與型別宣告，前後端皆透過 `@prestage/shared` 引用。`npm run dev` 先編譯 shared，再同時執行 shared 監看、後端監看與 Vite；修改 shared 後會重新編譯，無須手動複製型別。

## 環境變數與資料庫

未設定 `.env` 也能使用 Mock。不需要真實 OpenAI Key 即可操作目前版本。

```powershell
Copy-Item backend/.env.example backend/.env
```

在本機自行填入 `DATABASE_URL`、`DIRECT_URL`，`OPENAI_API_KEY` 可保持空白；此電腦目前為 `PORT=3001`、`DATA_MODE=database`、`ALLOW_DEV_SEED=no`，新組員仍可使用範例的 `DATA_MODE=mock`。真實密碼與完整 URI 不得貼進聊天、提交 Git 或輸出至日誌。

Prisma 固定使用 6.19.3，連線設定於 `schema.prisma` 的 `url` 與 `directUrl`，並使用該版本的 Prisma Client，不使用 v7 driver adapter。Supabase Session pooler 的 5432 URI 可以同時填入兩個 URL；密碼部分需百分比編碼。不要改成環境無法連線的 IPv6 direct host。

**真實資料庫已連線，初始遷移與 Seed 已完成。** 已確認 7 張表、6 個額外索引與 7 個外鍵，Seed 重跑未增加資料，旗標已恢復 no。以下為維護指令，此電腦不需再次初始化；後續操作仍須由 D 確認目標及取得授權：

```powershell
npm run db:check     # SELECT 1 唯讀連線檢查
npm run db:deploy    # 套用納入版本控制的 SQL，不需要 Shadow Database
# 本機 .env 暫設 ALLOW_DEV_SEED=yes，確認開發資料庫後才執行
npm run db:seed
```

Seed 完成後恢復 `ALLOW_DEV_SEED=no`；設定 `DATA_MODE=database` 並重新啟動才會使用資料庫。無法連線時不會偷偷切回 Mock。後續 Schema 修改、Shadow Database 安全方案與權限規劃請讀 [資料庫文件](docs/database.md)。

## 驗證

```powershell
npm run build
npm run typecheck
npm run test
npm run lint
npm run format:check
npm run db:validate
```

單元測試涵蓋資料契約、骨架鏡像、原子指令、邊界、時間差、JSON、API CRUD、跨工作空間隔離與版本衝突。這些使用記憶體 Repository；另已完成真實 PostgreSQL API 新增、儲存、修改、重開、409 衝突及程序重啟後持久化驗收，見 [資料庫初始化紀錄](docs/database-initialization.md)。`db:validate` 僅離線解析 Schema。

## 協作與進度

成員 A 負責 MediaPipe 單人骨架；B 負責 Three.js 舞台及動畫；C 負責 OpenAI 指令與語音；D 負責共用契約、引擎、API、資料庫與整合。完整交接見 [團隊分工](docs/team-responsibilities.md)。

分支規範：`main` 穩定版本、`develop` 整合；A 使用 `feature/motion-capture`，B 使用 `feature/stage-viewer`，C 使用 `feature/ai-assistant`，D 使用 `feature/choreography-engine`。功能分支 PR 至 develop，整合測試通過再 PR 至 main。提交與 PR 使用繁體中文。重大契約、套件、架構與資料庫修改由 D 協調。本次未提交、推送、建立遠端分支或加入授權。

開發資料庫已驗收完成，下一步為各模組以合成資料獨立開發，再整合單人影片 → 動作素材 → 11 人動畫 → AI 多輪修改 → 儲存重開的完整流程。2027/01/05 雛形、01/07 整合測試、01/08–09 展示文件、01/10 報名檢查。未完成：實際影片辨識、3D 動畫／視角、AI 文字解析、語音、正式認證、私人雲端儲存、歷史版本介面。

參考：[Prisma v6 連線設定](https://www.prisma.io/docs/orm/v6/prisma-schema/overview/data-sources)、[Supabase Prisma 指南](https://supabase.com/docs/guides/database/prisma)、[Tailwind Vite 整合](https://tailwindcss.com/docs/installation/using-vite)。

完整版本與本次驗收範圍見 [初始交付紀錄](docs/initial-delivery.md)。
