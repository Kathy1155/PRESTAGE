import { MockChat } from './MockChat';
import { useState } from 'react';
import { Braces, Sparkles } from 'lucide-react';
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
  const [local, setLocal] = useState(true);
  const [json, setJson] = useState(
    '[{"type":"setFormation","rows":[4,3,4],"spacingX":1.8,"spacingZ":2}]',
  );
  return (
    <section className="assistant-section">
      <h2>
        <Sparkles size={15} /> AI 協作編舞{' '}
        <span className="tag">{local ? '本機 Qwen' : '模擬測試'}</span>
      </h2>
      <label>
        編舞模式{' '}
        <select
          value={local ? 'local' : 'mock'}
          onChange={(e) => setLocal(e.target.value === 'local')}
        >
          <option value="local">本機 Qwen3 4B</option>
          <option value="mock">模擬測試</option>
        </select>
      </label>
      <MockChat key={String(local)} local={local} state={state} onCommands={onCommands} />
      <details>
        <summary>JSON 測試指令（直接執行）</summary>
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
      </details>
    </section>
  );
}
