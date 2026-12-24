# 團隊分工與交接

| 成員         | 目錄                                                                                            | 現有入口                                         | 下一步                                                               |
| ------------ | ----------------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------- |
| A 人體辨識   | frontend/src/motion                                                                             | MotionCaptureProps、合成 MotionClip              | 瀏覽器影片／攝影機、33 點擷取、正規化與缺失補值                      |
| B 舞台動畫   | frontend/src/stage                                                                              | StageViewerProps、2D 實作、playback/motionTimeMs | Three.js 舞台／人偶、骨架動畫、正側俯視與評審視角                    |
| C AI 語音    | frontend/src/assistant、backend/src/modules/ai、speech                                          | AIAssistantProps、ParseChoreography、501 路由    | 後端 OpenAI Structured Outputs、多輪 context、MediaRecorder 與轉文字 |
| D 引擎與整合 | frontend/src/engine、project、components；backend/src/database、projects、motions；shared；docs | 指令引擎、API、Prisma、介面                      | 資料庫連線驗收、整合完整展示流程                                     |

A 的輸入是使用者明確選取的單人影片／攝影機，輸出 onClipReady(MotionClip)，錯誤走 onError(繁體中文)。先以 shared 的 createMockMotion 作交換測試。不要將影像正規化座標直接輸出為公尺。

B 接收 stage、dancers、motions、playback、selectedDancerId；選取回 onSelectDancer(id)，移位回 onMoveDancer({dancerId,position})，視角回 onViewChange(view)。不得另存一份長期舞者狀態，不直接寫資料庫，不修改原始 MotionClip。createMockState 加 createMockMotion 可不依賴 A 直接渲染。鏡像由 B 在採樣後轉換一次；D 只儲存旗標。舞者 facing=0 朝 +Z；Three.js 內部才轉弧度。

C 接收目前 ProjectState 與使用者文字，輸出 AICommand[]，交給 onCommands，禁止直接 set 任意專案欄位或存取 Prisma。ParseChoreography 定義 conversationId 交換介面，實際對話儲存與 SDK 尚未實作；目前 JSON 與快捷鍵皆明示測試，不是自然語言解析。後端只回 501，實作時應以 Zod 驗證 Structured Outputs，不得執行任意程式碼。

共同契約在 shared/src，新增指令／格式版本由 D 協調。不得為各自模組複製另一套 Dancer／Project。每個模組可先用合成資料獨立開發；不要要求 A 完成後 B 才能開始。大型檔案、真人素材、付費服務與 Key 不納入 Git。
