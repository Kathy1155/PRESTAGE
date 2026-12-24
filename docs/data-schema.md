# 共用資料交換規格 v1

實際來源為 shared/src，各型別以對應 Zod Schema 推導，不另外維護不相容的介面。AI 與匯入資料一律先驗證，unknown 欄位由 strict schema 拒絕。

| 型別          | 核心欄位與用途                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| MotionClip    | id、name、formatVersion=1、source(mock/capture)、durationMs、coordinateSystem、unit、referenceHeight、frames |
| MotionFrame   | timeMs、33 個固定 MediaPipe 索引 landmarks；每點 x/y/z/visibility                                            |
| Dancer        | id、name、height、position、facing、motionId 或 null、mirrored、offsetMs                                     |
| Stage         | width、depth、height、judgePosition、view(front/side/top/judge)                                              |
| Formation     | id、name、rows、spacingX、spacingZ；站位實際來源是 dancers.position                                          |
| Timeline      | durationMs、currentTimeMs、keyframes；分配與 offset 以 Dancer 為唯一來源                                     |
| ProjectState  | formatVersion、stage、dancers、motionIds、formation、timeline                                                |
| Project       | id、workspaceId、name、stateVersion、state、createdAt、updatedAt                                             |
| ProjectBundle | format=prestage-project、version=1、project、motions                                                         |

ProjectState 不重複內嵌骨架。Formation 是自動隊形的參數摘要，不複製另一份站位；手動移位／增刪會清除摘要。播放中的 playing 為 UI 暫時狀態，不儲存在資料庫；儲存時記錄 currentTimeMs，重新開啟保持暫停。時間軸素材分配與時間差只儲存一次於 Dancer，keyframes 為未來走位預留，目前不播放走位。

## 單位、座標與骨架

舞台、身高與位置以公尺，時間毫秒，facing 角度制，0 朝 +Z。觀眾位於 +Z，從觀眾看向舞台，+X 在畫面右方，+Y 向上。舞台水平中心為原點；舞者 position.y 是舞台頂面相對高度，渲染時再加 Stage.height，不能把平台高度灌進骨架。每排由前向後，因此 rows[0] 位於較大的 Z。

骨架 coordinateSystem 固定 `hip-relative-x-right-y-up-z-front`、unit=`meters`。先取 MediaPipe world landmarks（公尺），不要直接使用 normalized image landmarks。A 將來源 Y 向下轉為 Y 向上、來源深度方向轉為 +Z 朝觀眾，減去索引 23／24 髖部中點，並確認 X 與觀眾視角一致；來源畫面若已自拍鏡像，必須先還原再正規化。用已知真人身高校準 referenceHeight，B 以 dancer.height/referenceHeight 縮放後才加舞台站位、朝向與平台高度。單攝影機深度是模型估計，不宣稱專業動捕精度。

每個影格固定保留 33 點與 visibility。建議 A 對 visibility<0.5 的點在短暫缺失（最多 200ms）沿用最後可信座標並保留低 visibility；超過則略過整個影格並提示，髖部無法定位時不輸出。這是交接規則，辨識及補值尚未實作。B 不應使用低可信點直接跳動，應保持上一個可信姿勢。影格 timeMs 嚴格遞增且不超出 durationMs。髖部中點需近似 0（schema 每軸和容差 0.02m）。

水平鏡像以身體自身左右反射 X，交換 1↔4、2↔5、3↔6、7↔8、9↔10、11↔12、13↔14、15↔16、17↔18、19↔20、21↔22、23↔24、25↔26、27↔28、29↔30、31↔32。shared/mirrorFrame 提供純函式。D 只儲存 mirrored，B 採樣後套用一次，不能改寫素材或舞台站位。

正 offsetMs 表示延後開始，localTime=currentTime-offsetMs，負數時尚未開始，超過素材長度停在最後影格；目前不循環。骨架採樣與動畫由 B 實作。

## AI 指令

AICommandSchema 是以 type 辨別的聯合型別。支援 setFormation、addDancer、removeDancer、moveDancer、updateDancer、setHeight、assignMotion、setMirror、setOffset、setStage。使用 CommandBatchSchema 驗證陣列（1–100 條），再由 executeCommands 原子執行。

```json
[
  { "type": "setFormation", "rows": [4, 3, 4], "spacingX": 1.8, "spacingZ": 2 },
  {
    "type": "setMirror",
    "dancerIds": ["00000000-0000-4000-8000-000000000100", "00000000-0000-4000-8000-000000000103"],
    "mirrored": true
  },
  { "type": "setOffset", "dancerId": "00000000-0000-4000-8000-000000000100", "offsetMs": 200 }
]
```

這個範例針對 createMockState 的舞者 ID。隊形總人數須吻合，舞者 ID／素材參照必須存在，位置不能超出台面寬深，身高 0.5–2.5m，最多 100 位舞者。指令不得包含任意程式碼。11 人的人數建立由使用者／上層 C 以 addDancer 指令批次處理，setFormation 本身不偷偷改變舞者人數。

## 匯入匯出與限制

匯出包含完整 Project 與使用中的短 MotionClip。匯入須驗證 format、version、所有資料欄位、UUID 唯一性與素材完整性，並改用新 Project ID 及目前開發工作空間，避免匯入檔案覆寫舊專案。整份 JSON 上限 10 MiB；API 單次請求 3 MiB、單一素材 2 MiB、最多 30 秒／1800 影格。大型素材未支援，未來改用私人 StorageProvider。合成資料在 createMockState、createMockMotion，沒有真人或音樂檔案。
