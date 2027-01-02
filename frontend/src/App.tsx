import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  CircleHelp,
  FolderOpen,
  Layers3,
  LayoutGrid,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  Users,
} from 'lucide-react';
import {
  DEV_WORKSPACE_ID,
  MOCK_MOTION_ID,
  MotionClipSchema,
  ProjectStateSchema,
  createMockMotion,
  createMockState,
} from '@prestage/shared';
import type { AICommand, MotionClip, Project, Stage } from '@prestage/shared';
import { executeCommands, createDancer } from './engine/commands';
import { projectApi } from './project/api';
import type { Mode } from './project/api';
import { downloadProject, MAX_PROJECT_FILE_BYTES, parseProjectFile } from './project/files';
import { StageViewer } from './stage/StageViewer';
import { MotionCapture } from './motion/MotionCapture';
import { AIAssistant } from './assistant/AIAssistant';
import { NumberField } from './components/NumberField';
function newProject(name = '未命名排舞專案', demo = false): Project {
  const state = createMockState();
  if (!demo) {
    state.dancers = [];
    state.formation = null;
    state.motionIds = [];
  }
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    workspaceId: DEV_WORKSPACE_ID,
    name,
    stateVersion: 1,
    state,
    createdAt: now,
    updatedAt: now,
  };
}
const messageOf = (error: unknown) =>
  error instanceof TypeError
    ? '無法連線至後端，請確認 API 已啟動。'
    : error instanceof Error && !error.message.startsWith('[')
      ? error.message
      : '設定無效，請確認人數、舞台邊界、欄位範圍與素材參照。';
const formatTime = (ms: number) =>
  `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${((ms % 60000) / 1000).toFixed(1).padStart(4, '0')}`;
export default function App() {
  const [project, setProject] = useState(() => newProject('11 人團舞・測試專案', true));
  const [motions, setMotions] = useState<MotionClip[]>([createMockMotion()]);
  const [selected, setSelected] = useState<string | null>(project.state.dancers[0]?.id ?? null);
  const [mode, setMode] = useState<Mode | 'offline'>('offline');
  const [notice, setNotice] = useState('正在確認後端連線…');
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(true);
  const [stored, setStored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [rows, setRows] = useState('4,3,4');
  const [spacingX, setSpacingX] = useState(1.8),
    [spacingZ, setSpacingZ] = useState(2);
  const [projectList, setProjectList] = useState<Project[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const state = project.state;
  const dancer = state.dancers.find((d) => d.id === selected);
  useEffect(() => {
    let active = true;
    projectApi
      .health()
      .then((r) => {
        if (active) {
          setMode(r.meta.mode);
          setNotice(r.data.message);
        }
      })
      .catch(() => {
        if (active) {
          setMode('offline');
          setNotice('後端尚未連線；目前僅在瀏覽器暫存，可匯出 JSON。');
        }
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!playing) return;
    const start = performance.now() - time;
    const timer = window.setInterval(() => {
      const next = Math.min(performance.now() - start, state.timeline.durationMs);
      setTime(Math.round(next));
      if (next >= state.timeline.durationMs) setPlaying(false);
    }, 33);
    return () => clearInterval(timer);
    // 播放開始時建立時鐘，播放位置更新不重設時鐘。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, state.timeline.durationMs]);
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
  const apply = (commands: AICommand[]) => {
    if (busy) return;
    try {
      const next = executeCommands(state, commands);
      setProject({ ...project, state: next });
      setDirty(true);
      setError('');
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const acceptClip = (input: MotionClip) => {
    const parsed = MotionClipSchema.safeParse(input);
    if (!parsed.success) {
      setError('動作素材格式不符共用規格。');
      return;
    }
    if (motions.some((m) => m.id === input.id)) {
      setError('此素材 ID 已存在。');
      return;
    }
    setMotions([...motions, input]);
    setProject({
      ...project,
      state: ProjectStateSchema.parse({ ...state, motionIds: [...state.motionIds, input.id] }),
    });
    setDirty(true);
  };
  const confirmDiscard = () =>
    !dirty || window.confirm('目前有未儲存變更，確定要開啟其他專案嗎？建議先儲存或匯出 JSON。');
  const load = (next: Project, clips: MotionClip[], isStored: boolean) => {
    setProject(next);
    setMotions(clips);
    setSelected(next.state.dancers[0]?.id ?? null);
    setStored(isStored);
    setDirty(!isStored);
    setTime(next.state.timeline.currentTimeMs);
    setPlaying(false);
    setError('');
    setProjectList(null);
  };
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const remote = await projectApi.motions();
      setMode(remote.meta.mode);
      for (const id of state.motionIds) {
        const clip = motions.find((m) => m.id === id);
        if (!clip) throw new Error('缺少專案動作素材。');
        const exists = remote.data.find((m) => m.id === id);
        if (exists && JSON.stringify(exists) !== JSON.stringify(clip))
          throw new Error('素材 ID 與伺服器內容衝突，請勿覆寫既有素材。');
        if (!exists) await projectApi.addMotion(clip);
      }
      const snapshot = {
        ...project,
        state: { ...state, timeline: { ...state.timeline, currentTimeMs: time } },
      };
      const result = stored
        ? await projectApi.save(snapshot)
        : await projectApi.create(project.name, snapshot.state);
      setProject(result.data);
      setStored(true);
      setDirty(false);
      setMode(result.meta.mode);
      setNotice(
        result.meta.mode === 'mock'
          ? '已儲存至 Mock 記憶體；後端重啟會清空，請匯出 JSON 留存。'
          : '已透過 API 儲存至資料庫。',
      );
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const field = (label: string, value: number, onCommit: (v: number) => void, step?: number) => (
    <NumberField
      key={`${label}-${value}`}
      label={label}
      value={value}
      onCommit={onCommit}
      step={step}
    />
  );
  const updateStage = (changes: Partial<Stage>) =>
    apply([{ type: 'setStage', stage: { ...state.stage, ...changes } }]);
  return (
    <div className="app-shell">
      <header className="toolbar">
        <div className="brand">
          <Layers3 size={23} />
          <strong>PRESTAGE</strong>
          <span>編舞工作區</span>
        </div>
        <div className="project-title">
          <input
            aria-label="專案名稱"
            maxLength={100}
            value={project.name}
            disabled={busy}
            onChange={(e) => {
              setProject({ ...project, name: e.target.value });
              setDirty(true);
            }}
          />
          <ChevronDown size={13} />
        </div>
        <div className="toolbar-actions">
          <button
            disabled={busy}
            onClick={() => {
              if (confirmDiscard()) load(newProject(), [], false);
            }}
          >
            <Plus size={15} />
            新建
          </button>
          <button
            disabled={busy}
            onClick={async () => {
              try {
                const r = await projectApi.list();
                setProjectList(r.data);
                setMode(r.meta.mode);
              } catch (e) {
                setError(messageOf(e));
              }
            }}
          >
            <FolderOpen size={15} />
            開啟
          </button>
          <button disabled={busy} onClick={() => fileRef.current?.click()}>
            <ArrowUpFromLine size={15} />
            匯入
          </button>
          <button
            onClick={() => {
              try {
                downloadProject({
                  format: 'prestage-project',
                  version: 1,
                  project: {
                    ...project,
                    state: { ...state, timeline: { ...state.timeline, currentTimeMs: time } },
                  },
                  motions: motions.filter((m) => state.motionIds.includes(m.id)),
                });
                setNotice('JSON 已匯出至瀏覽器下載資料夾。');
              } catch (e) {
                setError(messageOf(e));
              }
            }}
          >
            <ArrowDownToLine size={15} />
            匯出
          </button>
          <button
            className="primary"
            disabled={busy || !project.name.trim()}
            onClick={() => void save()}
          >
            <Save size={15} />
            {busy ? '儲存中…' : '儲存專案'}
          </button>
        </div>
      </header>
      <div className="status-strip">
        <span className={`mode-tag ${mode === 'database' ? 'database' : ''}`}>
          {mode === 'mock' ? 'MOCK 測試模式' : mode === 'offline' ? '本機暫存模式' : '資料庫模式'}
        </span>
        <span>{notice}</span>
        <span className="save-state">
          {dirty ? (
            '● 尚未儲存'
          ) : (
            <>
              <Check size={13} />
              已儲存
            </>
          )}
        </span>
      </div>
      {error && (
        <div role="alert" className="error-banner">
          <span>操作未完成：{error}</span>
          <button onClick={() => setError('')}>關閉</button>
        </div>
      )}
      <div className="workspace">
        <aside className="left-panel">
          <div className="panel-heading">
            <h2>
              <Users size={16} />
              舞者 <span className="count">{state.dancers.length}</span>
            </h2>
            <button
              className="icon-button"
              aria-label="新增舞者"
              disabled={busy || state.dancers.length >= 100}
              onClick={() => {
                const next = createDancer(state.dancers.length + 1);
                apply([{ type: 'addDancer', dancer: next }]);
                setSelected(next.id);
              }}
            >
              <Plus size={17} />
            </button>
          </div>
          <div className="dancer-list">
            {state.dancers.map((d, i) => (
              <button
                key={d.id}
                className={`dancer-row ${selected === d.id ? 'selected' : ''}`}
                disabled={busy}
                onClick={() => setSelected(d.id)}
              >
                <span className="dancer-number">{String(i + 1).padStart(2, '0')}</span>
                <span>
                  {d.name}
                  <small>
                    {Math.round(d.height * 100)} cm{d.mirrored ? ' · 鏡像' : ''}
                  </small>
                </span>
                <span
                  className="motion-dot"
                  aria-label={d.motionId ? '已分配動作' : '尚未分配動作'}
                >
                  {d.motionId ? '●' : '○'}
                </span>
              </button>
            ))}
          </div>
          <section className="formation-section">
            <h2>
              <LayoutGrid size={15} />
              隊形設定
            </h2>
            <label className="field">
              <span>每排人數（前 → 後）</span>
              <input aria-label="每排人數" value={rows} onChange={(e) => setRows(e.target.value)} />
            </label>
            <div className="field-grid">
              {field('水平間距 m', spacingX, setSpacingX)}
              {field('前後間距 m', spacingZ, setSpacingZ)}
            </div>
            <button
              className="full-button"
              disabled={busy}
              onClick={() =>
                apply([
                  {
                    type: 'setFormation',
                    rows: rows
                      .split(/[,，、\s]+/)
                      .filter(Boolean)
                      .map(Number),
                    spacingX,
                    spacingZ,
                  },
                ])
              }
            >
              產生對稱隊形
            </button>
          </section>
          <section className="motion-library">
            <h2>
              <Layers3 size={15} />
              動作素材庫 <span className="count">{motions.length}</span>
            </h2>
            {motions.map((m) => (
              <div className="motion-item" key={m.id}>
                <span className="clip-icon">
                  <Play size={13} />
                </span>
                <div>
                  {m.name}
                  <small>
                    {(m.durationMs / 1000).toFixed(1)} 秒 ·{' '}
                    {m.source === 'mock' ? '合成測試資料' : '真人辨識資料'}
                  </small>
                </div>
              </div>
            ))}
            {!motions.some((m) => m.id === MOCK_MOTION_ID) && (
              <button
                disabled={busy}
                className="full-button"
                onClick={() => acceptClip(createMockMotion())}
              >
                載入合成測試素材
              </button>
            )}
            <MotionCapture onClipReady={acceptClip} onError={setError} />
          </section>
        </aside>
        <main className="center-panel">
          <div className="stage-toolbar">
            <span>
              <span className="small-dot" />
              隊形預覽
            </span>
            <div className="view-tabs">
              <button
                type="button"
                className={state.stage.view === 'top' ? 'active' : ''}
                aria-pressed={state.stage.view === 'top'}
                onClick={() => updateStage({ view: 'top' })}
              >
                俯視 2D
              </button>
              <button
                type="button"
                className={state.stage.view !== 'top' ? 'active' : ''}
                aria-pressed={state.stage.view !== 'top'}
                onClick={() => updateStage({ view: 'judge' })}
              >
                3D 舞台
              </button>
            </div>
            <span className="stage-dimensions">
              {state.stage.width} × {state.stage.depth} m
            </span>
          </div>
          <div className="stage-canvas">
            <div className="canvas-caption">
              <span>{state.stage.view === 'top' ? 'TOP VIEW' : '3D STAGE'}</span>
              <span>1 格 = 1 公尺</span>
            </div>
            <fieldset disabled={busy} className="stage-interaction">
              <StageViewer
                stage={state.stage}
                dancers={state.dancers}
                motions={motions}
                playback={{ playing, currentTimeMs: time, durationMs: state.timeline.durationMs }}
                selectedDancerId={selected}
                onSelectDancer={setSelected}
                onMoveDancer={({ dancerId, position }) =>
                  apply([{ type: 'moveDancer', dancerId, position }])
                }
                onViewChange={(view) => updateStage({ view })}
              />
            </fieldset>
            <div className="canvas-footer">
              <span>+X 右方 · +Z 觀眾方向</span>
              <span>點選舞者，再點舞台調整位置</span>
            </div>
          </div>
          <div className="timeline">
            <div className="playback-toolbar">
              <button
                className="play-button"
                aria-label={playing ? '暫停播放' : '開始播放'}
                onClick={() => {
                  if (!playing && time >= state.timeline.durationMs) setTime(0);
                  setPlaying(!playing);
                }}
              >
                {playing ? <Pause size={18} /> : <Play size={18} />}
              </button>
              <button
                className="icon-button"
                aria-label="回到起點"
                onClick={() => {
                  setTime(0);
                  setPlaying(false);
                }}
              >
                <RotateCcw size={16} />
              </button>
              <span className="time-display">
                {formatTime(time)} <small>/ {formatTime(state.timeline.durationMs)}</small>
              </span>
              <span className="timeline-note">時間軸預覽 · 骨架動畫由 B 串接</span>
            </div>
            <input
              className="time-slider"
              aria-label="播放時間"
              type="range"
              min="0"
              max={state.timeline.durationMs}
              step="10"
              value={time}
              onChange={(e) => {
                setPlaying(false);
                setTime(Number(e.target.value));
              }}
            />
            <div className="timeline-ruler">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <span key={n}>{Math.round((state.timeline.durationMs * n) / 500) / 10}s</span>
              ))}
            </div>
            <div className="timeline-track">
              <span>所有舞者</span>
              <div>
                <span>
                  {state.dancers.filter((d) => d.motionId).length} 位已分配動作 · 本機編排狀態
                </span>
              </div>
            </div>
          </div>
        </main>
        <aside className="right-panel">
          <fieldset disabled={busy} className="property-fields">
            <section className="properties">
              <h2>
                <SlidersHorizontal size={15} />
                舞者屬性
              </h2>
              {dancer ? (
                <>
                  <div className="selected-title">
                    <strong>{dancer.name}</strong>
                    <button
                      className="icon-button danger"
                      aria-label="刪除選取舞者"
                      onClick={() => {
                        apply([{ type: 'removeDancer', dancerId: dancer.id }]);
                        setSelected(null);
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <div className="field-grid">
                    {field(
                      '身高 cm',
                      Math.round(dancer.height * 100),
                      (v) => apply([{ type: 'setHeight', dancerId: dancer.id, height: v / 100 }]),
                      1,
                    )}
                    {field(
                      '面向 °',
                      dancer.facing,
                      (v) =>
                        apply([
                          { type: 'updateDancer', dancerId: dancer.id, changes: { facing: v } },
                        ]),
                      1,
                    )}
                    {field('左右 X m', dancer.position.x, (x) =>
                      apply([
                        {
                          type: 'moveDancer',
                          dancerId: dancer.id,
                          position: { ...dancer.position, x },
                        },
                      ]),
                    )}
                    {field('前後 Z m', dancer.position.z, (z) =>
                      apply([
                        {
                          type: 'moveDancer',
                          dancerId: dancer.id,
                          position: { ...dancer.position, z },
                        },
                      ]),
                    )}
                  </div>
                  <label className="field">
                    <span>動作素材</span>
                    <select
                      value={dancer.motionId ?? ''}
                      onChange={(e) =>
                        apply([
                          {
                            type: 'assignMotion',
                            dancerIds: [dancer.id],
                            motionId: e.target.value || null,
                          },
                        ])
                      }
                    >
                      <option value="">未分配動作</option>
                      {motions
                        .filter((m) => state.motionIds.includes(m.id))
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="checkbox-field">
                    <input
                      type="checkbox"
                      checked={dancer.mirrored}
                      onChange={(e) =>
                        apply([
                          { type: 'setMirror', dancerIds: [dancer.id], mirrored: e.target.checked },
                        ])
                      }
                    />
                    水平鏡像動作
                  </label>
                  {field(
                    '動作時間差 ms',
                    dancer.offsetMs,
                    (offsetMs) => apply([{ type: 'setOffset', dancerId: dancer.id, offsetMs }]),
                    100,
                  )}
                  <button
                    className="full-button"
                    onClick={() => {
                      const motionId = dancer.motionId;
                      if (!state.dancers.length) return;
                      apply([
                        {
                          type: 'assignMotion',
                          dancerIds: state.dancers.map((d) => d.id),
                          motionId,
                        },
                      ]);
                    }}
                  >
                    將此動作套用至所有舞者
                  </button>
                </>
              ) : (
                <p className="muted">選取舞者以編輯屬性。</p>
              )}
            </section>
            <section className="stage-properties">
              <h2>舞台與評審</h2>
              <div className="field-grid">
                {field('舞台寬 m', state.stage.width, (width) => updateStage({ width }))}
                {field('舞台深 m', state.stage.depth, (depth) => updateStage({ depth }))}
                {field('舞台高 m', state.stage.height, (height) => updateStage({ height }))}
                {field('評審高 m', state.stage.judgePosition.y, (y) =>
                  updateStage({ judgePosition: { ...state.stage.judgePosition, y } }),
                )}
                {field('評審 X m', state.stage.judgePosition.x, (x) =>
                  updateStage({ judgePosition: { ...state.stage.judgePosition, x } }),
                )}
                {field('評審 Z m', state.stage.judgePosition.z, (z) =>
                  updateStage({ judgePosition: { ...state.stage.judgePosition, z } }),
                )}
              </div>
              <small className="muted">評審位置已連接狀態，視角呈現由 B 串接。</small>
            </section>
            <AIAssistant state={state} onCommands={apply} onError={setError} />
          </fieldset>
        </aside>
      </div>
      <footer className="app-footer">
        <span>
          <CircleHelp size={12} />
          初賽 MVP · 所有測試素材皆為合成資料
        </span>
        <span>
          {state.dancers.length} 位舞者 · 格式 v1 · 狀態版本 {project.stateVersion}
        </span>
      </footer>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file || !confirmDiscard()) return;
          try {
            if (file.size > MAX_PROJECT_FILE_BYTES) throw new Error('專案檔案最多 10 MiB。');
            const bundle = parseProjectFile(await file.text());
            load(
              {
                ...bundle.project,
                id: crypto.randomUUID(),
                workspaceId: DEV_WORKSPACE_ID,
                stateVersion: 1,
              },
              bundle.motions,
              false,
            );
            setNotice('JSON 已匯入為新專案，尚未儲存至後端。');
          } catch (err) {
            setError(messageOf(err));
          }
        }}
      />
      {projectList && (
        <div className="modal-backdrop">
          <section className="project-dialog" role="dialog" aria-modal="true" aria-label="開啟專案">
            <h2>
              開啟專案 <span className="tag">{mode === 'mock' ? 'Mock 記憶體' : '資料庫'}</span>
            </h2>
            {!projectList.length && <p>尚無已儲存專案。</p>}
            {projectList.map((p) => (
              <button
                key={p.id}
                onClick={async () => {
                  if (!confirmDiscard()) return;
                  try {
                    const r = await projectApi.get(p.id),
                      clips = await projectApi.motions();
                    load(
                      r.data,
                      clips.data.filter((m) => r.data.state.motionIds.includes(m.id)),
                      true,
                    );
                    setMode(r.meta.mode);
                  } catch (e) {
                    setError(messageOf(e));
                  }
                }}
              >
                <FolderOpen size={16} />
                <span>
                  {p.name}
                  <small>
                    版本 {p.stateVersion} · {new Date(p.updatedAt).toLocaleString('zh-TW')}
                  </small>
                </span>
              </button>
            ))}
            <button className="full-button" onClick={() => setProjectList(null)}>
              關閉
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
