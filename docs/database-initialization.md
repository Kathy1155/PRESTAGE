# prestage-dev 首次初始化與持久化驗收

使用者已確認目標為 PRESTAGE 組織下的 prestage-dev，並授權首次遷移、合成測試資料初始化及 API 持久化驗收。沒有輸出密碼、API Key 或完整連線字串。

## 遷移

前置唯讀檢查確認 public 沒有資料表及遷移紀錄。初始 SQL 與 Schema 離線比對一致，僅有預期的 CREATE SCHEMA、列舉型別、資料表、索引與新增外鍵，沒有 DROP、TRUNCATE 或資料寫入／刪除指令。

已透過專案內 npm 10.9.9 工具副本執行 db:deploy，成功套用 `20261225000000_init`，並從資料庫系統目錄確認：

- 應用程式表 7 張：User、Workspace、WorkspaceMember、Project、ProjectState、MotionAsset、ProjectVersion。
- 額外索引 6 個（不含各表主鍵索引），外鍵 7 個，名稱皆符合初始 SQL。
- _prisma_migrations 的該筆遷移有完成時間，沒有回滾紀錄。

沒有執行 migrate reset、db push、清空或任意刪表。

## Seed

首次 Seed 因 P2028 交易逾時未完成；唯讀檢查七張表皆為 0 筆，沒有殘留部分初始化資料。調整開發 Seed 的單一交易期限為 30 秒、等待上限 10 秒後成功；保留原子交易與固定 UUID upsert，不覆寫既有資料。錯誤僅輸出安全的 Prisma 代碼，不輸出原始例外。

成功初始化後各表筆數為：User=1、Workspace=1、WorkspaceMember=1、Project=1、ProjectState=1、MotionAsset=1、ProjectVersion=0。再次執行 Seed 後筆數完全相同，已驗證不重複建立資料。

每次執行 Seed 都以 finally 恢復 ALLOW_DEV_SEED=no，包含失敗時。目前本機 backend/.env 維持 DATA_MODE=database、ALLOW_DEV_SEED=no，仍被 Git 忽略。範例 .env.example 保持 mock/no，供新組員獨立開發。

## 真實 API 與程序重啟

重新啟動服務後，GET /api/health/database 回傳 mode=database、connected=true。已透過 API 新增一個合成驗收專案，儲存狀態、重新命名、讀取專案與專案狀態，並從清單重新取得。同時直接以 Prisma 讀取 PostgreSQL，確認同一筆專案確實存在。

驗收專案 ID：`eae01062-92e6-4b8a-bac7-5a6f47abbff1`，名稱以「PostgreSQL 持久化驗收」開頭。專案有 11 位舞者，第一位身高 1.82m、mirrored=true、offsetMs=250，儲存與重新命名後 stateVersion=3。以過期版本 1 更新時回 409 VERSION_CONFLICT，較新狀態沒有被覆蓋。

完整停止並重新啟動後端程序後，API 及 PostgreSQL 直接查詢仍保留上述同一筆資料與版本；已確認使用真實持久化儲存，而非記憶體 Mock。

目前保留 Seed 專案及 API 驗收專案，共 2 個專案與 2 筆 ProjectState，沒有刪除測試資料。MotionAsset 的 MOCK 來源只表示合成骨架素材，並不表示 API 使用記憶體模式；API 模式以 meta.mode=database 判定。

## 維護限制

本次沒有 Git 提交或 GitHub 推送。後續結構修改與新遷移由 D 管理；仍需確認目標與使用者授權，不得將共享庫作為 Shadow Database。本次驗收未包含正式會員認證、外部 AI、語音、3D 動畫或備份還原演練。
