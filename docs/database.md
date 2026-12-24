# PostgreSQL 與 Prisma

**PRESTAGE 組織的 prestage-dev 已完成真實連線、首次遷移、Seed 與後端重啟持久化驗收。** 本機目前 DATA_MODE=database、ALLOW_DEV_SEED=no。詳見 [初始化紀錄](database-initialization.md)。 專案採 Prisma ORM 6.19.3 與 prisma-client-js，刻意不混用 v7 的設定與 adapter。

```mermaid
erDiagram
  User ||--o{ WorkspaceMember : 加入
  Workspace ||--o{ WorkspaceMember : 包含
  Workspace ||--o{ Project : 擁有
  User ||--o{ Project : 建立
  Project ||--o| ProjectState : 目前狀態
  Project ||--o{ ProjectVersion : 明確歷史版本
  Workspace ||--o{ MotionAsset : 素材
```

User 預留唯一 authId 對接 Supabase Auth，不儲存密碼。WorkspaceMember 複合主鍵確保一個使用者在同一工作空間只有一筆會員資料，role 為 ADMIN／EDITOR／VIEWER。Project 按工作空間與修改時間索引，外鍵 Restrict 避免誤刪擁有專案的工作空間／建立者；刪除 Project 則 Cascade 狀態與明確歷史版本。刪除使用者／工作空間需未來獨立生命週期與資料保留流程。

ProjectState 以 projectId 作一對一主鍵，JSONB 僅儲存 ProjectState；stateVersion 欄位是樂觀鎖版本，formatVersion 是格式辨識。ProjectVersion 只有明確建立版本時才保存快照，現階段沒有歷史 API。MotionAsset 保存工作空間歸屬、來源、格式、版本、長度、大小、MIME、儲存位置及短骨架 JSONB。為維持 MotionClip 可獨立還原，data 內有素材交換格式的基本欄位；查詢欄位從同一個已驗證 clip 衍生，API 不提供分開修改。長影片／3D 模型未上傳。Project JSONB 的 motionIds 為軟參照，由服務層驗證同工作空間素材存在；目前沒有素材刪除 API，未來新增時須防止懸空參照。

## 本機環境

先確認 .gitignore 排除真實 .env，再複製 backend/.env.example 到 backend/.env。自行在本機貼入 Supabase Dashboard → Connect → Shared Session pooler → URI（5432）。

| 變數           | 設定                                                             |
| -------------- | ---------------------------------------------------------------- |
| DATABASE_URL   | Session pooler PostgreSQL URI；保留 Dashboard 的主機與使用者格式 |
| DIRECT_URL     | 初期可與 DATABASE_URL 相同的 Session pooler 5432 URI             |
| OPENAI_API_KEY | 目前可留白，之後僅後端使用                                       |
| PORT           | 3001                                                             |
| DATA_MODE      | 範例預設 mock；此電腦目前 database                               |
| ALLOW_DEV_SEED | no 預設；確認開發目標後暫設 yes                                  |

密碼中的 @、:、/、#、?、% 等字元須只對密碼部分百分比編碼，不能把整條 URI 編碼。不要求在聊天貼出密碼。不要使用目前網路無法連線的 IPv6 direct host，不使用 transaction pooler 6543 作遷移。Prisma 6 的 url 用於執行、directUrl 用於遷移。依 Dashboard 支援設定 SSL，不關閉憑證驗證以規避問題。

## 首次遷移與檢查

初始 SQL 透過 `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script` 離線產生，位於 prisma/migrations；已經使用者確認並套用至 prestage-dev。以下為首次初始化的維護參考，此電腦不需重做。先由 D 核對 SQL，確認 Supabase 專案是 prestage-dev、預期 schema 中沒有衝突資料表，取得使用者對本次真實操作的確認後執行：

```powershell
npm run db:validate  # 不連線的 schema 解析
npm run db:check     # SELECT 1；不輸出連線字串
npm run db:deploy    # migrate deploy，套用既有 migration
npm run db:seed      # 只有 ALLOW_DEV_SEED=yes 才會執行
```

Seed 以固定 UUID upsert 建立合成測試使用者、工作空間、ADMIN、動作素材與專案，不覆寫既有資料；Seed 跑完恢復旗標。以上真實步驟已執行成功，Seed 重跑的筆數不變，旗標已恢復 no；database 模式的建立 → 修改 → 重開 → 版本衝突 → 後端重新啟動後重開皆已驗證。Seed 曾遇到 P2028 交易逾時，已將開發 Seed 交易期限設為 30 秒、等待上限 10 秒，仍維持整筆交易回滾與不覆寫既有資料。

## 後續結構變更

Windows 在 database 模式執行時會載入 Prisma 的原生引擎 DLL。執行包含 prisma generate 的 build／typecheck 前，先停止開發服務，避免引擎更新時發生 EPERM 檔案鎖定；驗證完成後重新啟動即可，不需要重設或重新遷移資料庫。

僅 D 產生並審查 migration，組員不可各自在共享庫跑 migrate dev。migrate deploy 使用已審查 SQL，無需 Shadow Database。若 D 需要 migrate dev，先建立獨立可拋棄的個人開發 PostgreSQL 與另一個獨立 shadow 資料庫，確認目標後以該版本 shadowDatabaseUrl 設定；不得使用共享 prestage-dev 或正式庫作 shadow。另一做法是 D 在隔離環境離線產生 diff，審查並測試後提交遷移。不得用 db push 代替紀錄，不執行 migrate reset 或無確認刪除資料。

Supabase Data API 保持停用。本機使用固定會員並按 workspace 篩選，不是正式 Auth；上線前整合 Supabase Auth、服務端授權、最小權限角色，若啟用 Data API 則先完成 RLS。StorageProvider 未實作，未來使用私人 bucket、授權後短效 signed URL、配額與刪除流程。另需備份／復原、保留政策及歷史版本管理。

官方參考：[Prisma v6 datasource](https://www.prisma.io/docs/orm/v6/prisma-schema/overview/data-sources)、[Prisma v6 CLI](https://www.prisma.io/docs/orm/v6/reference/prisma-cli-reference)、[Supabase Prisma](https://supabase.com/docs/guides/database/prisma)。
