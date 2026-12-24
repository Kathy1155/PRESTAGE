import { useState } from 'react';
import { Braces, Mic, Sparkles } from 'lucide-react';
import type { AICommand, ProjectState } from '@prestage/shared';
import { CommandBatchSchema } from '@prestage/shared';
export interface AIAssistantProps {
  state: ProjectState;
  onCommands: (commands: AICommand[]) => void;
  onError: (message: string) => void;
}
export type ParseChoreography = (input: {
  text: string;
  state: ProjectState;
  conversationId?: string;
}) => Promise<{ commands: AICommand[]; conversationId: string }>;
export function AIAssistant({ state, onCommands, onError }: AIAssistantProps) {
  const [json, setJson] = useState(
    '[{"type":"setFormation","rows":[4,3,4],"spacingX":1.8,"spacingZ":2}]',
  );
  return (
    <section className="assistant-section">
      <h2>
        <Sparkles size={15} /> AI 協作編舞 <span className="tag">測試入口</span>
      </h2>
      <p className="muted">
        文字理解與語音由成員 C 開發中。目前直接驗證並執行 JSON 指令，與手動編排共用狀態。
      </p>
      <div className="assistant-presets">
        <button
          onClick={() =>
            onCommands([{ type: 'setFormation', rows: [4, 3, 4], spacingX: 1.8, spacingZ: 2 }])
          }
        >
          前 4・中 3・後 4
        </button>
        <button
          onClick={() => {
            const sorted = [...state.dancers].sort(
              (a, b) => b.position.z - a.position.z || a.position.x - b.position.x,
            );
            const front = sorted.filter((d) => d.position.z === sorted[0]?.position.z);
            if (front.length < 2) {
              onError('前排需要至少兩位舞者。');
              return;
            }
            onCommands([
              {
                type: 'setMirror',
                dancerIds: [front[0]!.id, front[front.length - 1]!.id],
                mirrored: true,
              },
            ]);
          }}
        >
          前排兩側鏡像
        </button>
      </div>
      <label className="json-label">
        <Braces size={13} /> 結構化指令
        <textarea
          aria-label="結構化 AI 測試指令"
          value={json}
          onChange={(e) => setJson(e.target.value)}
          spellCheck={false}
        />
      </label>
      <div className="assistant-actions">
        <button disabled title="語音輸入開發中">
          <Mic size={14} /> 語音開發中
        </button>
        <button
          className="primary"
          onClick={() => {
            try {
              onCommands(CommandBatchSchema.parse(JSON.parse(json)));
            } catch {
              onError('指令格式不符，請確認 JSON 與共用指令規格。');
            }
          }}
        >
          執行測試指令
        </button>
      </div>
    </section>
  );
}
