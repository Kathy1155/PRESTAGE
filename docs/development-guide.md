# 新組員開發指南

安裝 VS Code、Git、Node.js 22.24.0、npm 10.9.9；不要混用套件管理器。已 clone 的成員直接開現有資料夾；新成員才執行：

```powershell
git clone https://github.com/Kathy1155/PRESTAGE.git
cd PRESTAGE
npm install
npm run dev
```

瀏覽器開 http://127.0.0.1:5173，後端 3001，shared 自動監看。新組員未設定 .env 時後端預設為記憶體 Mock，重啟會清空；此電腦已完成 prestage-dev 初始化，使用 database 模式並已驗證重啟後資料保留。影片／模型／私人素材不加入專案；A 在瀏覽器端處理使用者授權影片。

若此電腦的全域 npm 顯示 `Class extends value undefined`，README 有不修改全域環境的本機 npm 指令。其他電腦不需要此替代方式。不要刪除 lockfile 來「修復」依賴；新增套件需 D 協調、根目錄安裝並更新 lockfile。

以下 Git 命令僅供使用者自行操作；Codex 不代為切換或建立分支。需要切換分支、合併或處理版本衝突時，Codex 先說明原因並提供操作建議。

```powershell
# 由使用者 D 建立 develop 後，組員再自行建立自己的功能分支
git switch develop
git switch -c feature/motion-capture
```

其他分支為 feature/stage-viewer、feature/ai-assistant、feature/choreography-engine。不要直接在 main 進行團隊功能開發。此骨架建立階段未自行切分支或 commit；現有變更需 D 檢閱後決定提交及 PR。功能 PR 先至 develop，測試整合後再到 main，提交與 PR 均為繁體中文。

## 開發、驗收與版本控制流程

提出需求 → Codex 開發 → 使用者驗收 → 問題修正 → 驗收通過 → 使用者自行提交及上傳。

Codex 負責依需求開發、修改程式碼、建置、測試及除錯。每次完成後，以繁體中文回報修改內容、測試結果、未驗證部分及建議的驗收步驟。使用者自行開啟網頁進行實際功能驗收，有問題再交由 Codex 修正；自動測試通過不代表使用者已驗收。

所有 Git 暫存、Commit、Push、分支建立、Pull Request、合併與遠端 Repository 變更均由使用者自行執行。Codex 不執行 `git add`、`git commit`、`git push`，不代替使用者提交、上傳或修改遠端；僅可提供繁體中文提交訊息與操作建議。未經使用者確認，不得將任何程式碼上傳至 GitHub，確認後仍由使用者自行操作。

## 開發與驗證指令

開始前閱讀 AGENTS.md 與 team-responsibilities.md。A／B 可以直接 import createMockMotion、createMockState；C 使用 AICommandSchema 和 CommandBatchSchema，不等待真實 Key；D 引擎不依賴 React、API 或資料庫。變更座標、格式或指令須一起改測試和 docs/data-schema.md。

```powershell
npm run build
npm run typecheck
npm run test
npm run lint
npm run format:check
npm run db:validate
```

修改格式用 npm run format。單元與 API 測試不碰 Supabase。真實資料庫只由 D 按 database.md 的確認流程處理。發現錯誤時提供可重現步驟與已去除秘密的訊息，不貼 .env、完整 URI、個人影片或原始敏感日誌。

整合順序：共用契約 → A 的短 MotionClip → B 的動畫取樣／鏡像／時間差 → C 結構化指令 → D 原子執行及儲存 → 真實資料庫重開驗收。未完成服務必須維持 501／開發中提示，不以假資料冒充真實服務結果。
