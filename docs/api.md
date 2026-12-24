# API v0.1

路徑前綴 /api，JSON 請求，單次限制 3 MiB。目前只在 loopback 提供固定開發使用者與工作空間；不接受客戶端 workspaceId。未實作正式認證，不可部署公開環境。真實資料庫使用相同路由與 Repository 介面。此電腦目前已切換 database；已驗證健康檢查 connected=true、專案新增／儲存／修改／重開、409 衝突及後端重啟持久化，詳見 database-initialization.md。

成功（204 除外）統一：

```json
{ "data": { "status": "ok" }, "meta": { "mode": "mock" } }
```

mode 為 mock 或 database；mock 僅記憶體，重啟清空，不代表 PostgreSQL 已連線。錯誤統一：

```json
{ "error": { "code": "VERSION_CONFLICT", "message": "此專案已有較新的版本，請重新開啟後再編輯。" } }
```

| 方法／路徑              | 請求                          | 成功 data／狀態                                 |
| ----------------------- | ----------------------------- | ----------------------------------------------- |
| GET /health             | 無                            | {status:"ok"}                                   |
| GET /health/database    | 無                            | {connected,status,message}；database 失敗為 503 |
| GET /projects           | 無                            | Project[]，目前包含狀態，供小型 MVP 使用        |
| POST /projects          | {name,state:ProjectState}     | Project，201；ID、歸屬、版本由伺服器建立        |
| GET /projects/:id       | UUID                          | Project                                         |
| PATCH /projects/:id     | {name,expectedVersion}        | 新版 Project；版本加 1                          |
| DELETE /projects/:id    | UUID                          | 204，刪除此專案與其狀態／歷史版本               |
| GET /projects/:id/state | UUID                          | {state,stateVersion}                            |
| PUT /projects/:id/state | {state,expectedVersion,name?} | 新版 Project；名稱與狀態同一交易                |
| GET /motions            | 無                            | MotionClip[]；目前 MVP 回傳短骨架               |
| POST /motions           | 完整 MotionClip               | MotionClip，201；單素材 2 MiB                   |
| GET /motions/:id        | UUID                          | MotionClip                                      |
| POST /choreography      | 尚未定稿，不會執行模型        | 501 NOT_IMPLEMENTED                             |
| POST /transcribe        | 尚未定稿，不會轉錄音訊        | 501 NOT_IMPLEMENTED                             |

Project、ProjectState、MotionClip 的實際欄位、schema 與限制見 data-schema.md 與 shared/src。建立時先上傳短素材，再建立引用它的專案；目前素材是不可覆寫的，同 ID 再 POST 回 409。匯入專案在前端驗證後作為新專案，存檔時確認伺服器素材 ID 與內容一致。

例如純 API 開發可在程式中引用 createMockMotion／createMockState，依序 POST /motions、POST /projects，保留回傳 id 與 stateVersion。更新範例：

```ts
const payload = {
  expectedVersion: project.stateVersion,
  name: '11 人團舞・排練版',
  state: { ...project.state, dancers: updatedDancers },
};
// PUT /api/projects/<回傳的 UUID>/state
// 成功回完整 Project，必須採用新的 stateVersion。
```

請求不得傳入伺服器產生的 workspaceId／createdById。state 裡所有 motionIds 都須存在於當前工作空間，即使舞者暫時未指定。全部欄位與邊界通過驗證後才寫庫，不允許部分寫入。API 不在每次拖曳／動畫影格時呼叫。

| HTTP | code                                    | 意義                                     |
| ---- | --------------------------------------- | ---------------------------------------- |
| 400  | VALIDATION_ERROR                        | JSON／UUID／欄位／狀態不符               |
| 400  | INVALID_MOTION_REFERENCE                | 工作空間缺少引用素材                     |
| 403  | FORBIDDEN / ORIGIN_DENIED / HOST_DENIED | 無開發會員權限或來源非本機               |
| 404  | NOT_FOUND                               | 不存在或不屬於目前工作空間，皆回同一訊息 |
| 409  | VERSION_CONFLICT / MOTION_EXISTS        | 舊版本或素材 ID 重複                     |
| 413  | PAYLOAD_TOO_LARGE / MOTION_TOO_LARGE    | 請求／素材太大                           |
| 501  | NOT_IMPLEMENTED                         | AI／語音尚未實作                         |
| 503  | SERVICE_UNAVAILABLE                     | 服務或資料庫不可用，不輸出原始例外       |

健康檢查 database 模式連線失敗也回 503，但保留 health 的 data 與 meta 格式便於診斷。未來接上 C 時，文字 API 必須傳經驗證的狀態與多輪 ID，回經 CommandBatchSchema 驗證的指令；不能回 SQL、任意程式碼或直接修改資料庫。
