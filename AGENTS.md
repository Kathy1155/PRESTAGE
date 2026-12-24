# PRESTAGE 開發規範

PRESTAGE 為 Coding 101 的 AI 智慧團舞編排與 3D 舞台預演系統。採正式產品基礎與初賽 MVP 範圍，模組化單體，不新增微服務、Python、Unity、Docker 或大型狀態管理框架。

## 責任範圍

A：`frontend/src/motion`；B：`frontend/src/stage`；C：`frontend/src/assistant`、`backend/src/modules/ai` 與 `speech`；D：`engine`、`project`、共用 UI、後端 Repository、Prisma、`shared`、整合與文件。各成員以 shared 合成資料獨立測試，不要求依序等待。不得以示意 UI 假裝真實 AI、辨識、儲存或 3D 已完成。

## 技術與契約

Node 22.24.0、npm 10.9.9、TypeScript strict、React／Vite、Tailwind 4、Express 5、Prisma 6.19.3、PostgreSQL。保留 lockfile。前後端共用 `@prestage/shared` 的 Zod schemas 與型別；shared 不得依賴 DOM、React、Node 或 Prisma。不要大量使用 any。手動及 AI 指令都走純函式引擎，整批驗證、失敗不修改原狀態。AI 不得直接執行程式或資料庫操作。

長度與身高以公尺、時間毫秒、面向角度制。X 為觀眾視角右方，Y 上方，Z 朝觀眾。舞台頂面相對高度與平台高度分開。MediaPipe 33 點髖部中心相對座標，鏡像需反射 X 並交換左右索引，只在呈現時處理一次，原素材與站位不變。資料格式細節見 docs/data-schema.md。

## 資料庫與安全

Schema 與遷移由 D 管理。Prisma 6 設定用 `url`／`directUrl`，不得混用 v7 設定。透過 Repository 存取，前端只呼叫 API；ProjectState JSONB 是主要狀態，MotionAsset 獨立保存短素材，禁止每影格寫庫。所有更新須驗證 stateVersion，衝突回 409。

真實遷移、Seed、資料刪除、GitHub 推送及付費服務必須先獲使用者確認。禁止 migrate reset、db push、任意刪表、把共享庫作 Shadow Database。Seed 須確認專用開發目標並暫設 ALLOW_DEV_SEED=yes。沒有設定真實連線時用明示 Mock，不得聲稱已通過 PostgreSQL 測試。

Public repository 禁止密碼、Key、真實 URI、私人影片與模型。先維護 .gitignore，再建環境檔。前端不得含 Key 或連線資訊。例外不得輸出原始 Prisma 訊息。固定開發身分只在 loopback 啟動，不信任客戶端 workspaceId；未完成驗證前不得部署公開服務。Supabase Data API 保持停用，開放前需 RLS 與角色規劃。不要自行新增開源授權。

## 介面與文字

所有介面、文件、說明與必要註解使用繁體中文及台灣術語；識別字用英文，UTF-8。使用 Lucide、繁中字型、6–8px 圓角、細框與適度留白。色彩只由 CSS Variables 管理：背景 #F4F1ED、面板 #E8E3DE、白卡 #FFFFFF、品牌 #9B8FAF、強調 #756485、輔助 #8299AE、成功 #94AA9B、提醒 #C18F91、文字 #514959、次要 #746C7B、邊框 #D8D1CA、舞台 #45434B。錯誤與狀態同時有文字，不能只用顏色。

## Git 與驗收

main 穩定、develop 整合；功能分支為 feature/motion-capture、feature/stage-viewer、feature/ai-assistant、feature/choreography-engine。功能 PR 至 develop，整合後至 main。提交與 PR 繁體中文；契約、依賴與架構重大修改由 D 協調。不得未確認自行 commit、push、建立遠端分支或變更 GitHub 設定。

完成後執行 build、typecheck、test、lint、format:check、db:validate；引擎及 API 變更應驗證原子性、權限範圍與衝突。文件必須反映實際行為，清楚報告未驗證部分。本機全域 npm 損壞時可用專案內 `node .local-tools/package/bin/npm-cli.js`，不要修改專案外的工具環境。
