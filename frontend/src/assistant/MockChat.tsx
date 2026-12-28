import { localProposal } from './aiClient';
import { useEffect, useRef, useState } from 'react';
import { Send, Mic } from 'lucide-react';
import type { AIAssistantProps } from './AIAssistant';
import { mockProposal } from './mockAssistant';
import './assistant.css';

export function MockChat({
  state,
  onCommands,
  local,
}: { local: boolean } & Pick<AIAssistantProps, 'state' | 'onCommands'>) {
  const [draft, setDraft] = useState('');
  const [history, setHistory] = useState<{ user: boolean; text: string }[]>([]);
  const [query, setQuery] = useState<{ text: string; source: typeof state } | null>(null);
  const [loading, setLoading] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const stale = query && query.source !== state;
  const [result, setResult] = useState<ReturnType<typeof mockProposal> | null>(null);
  const proposal = query && !loading && !stale ? result : null;
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  function append(text: string, user = false) {
    setHistory((old) => [...old.slice(-49), { text, user }]);
  }
  async function send(text: string) {
    if ((query && !error) || !text.trim()) return;
    if (error) append(error);
    append(text.trim(), true);
    setQuery({ text: text.trim(), source: state });

    setDraft('');
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    try {
      const next = local
        ? await localProposal(text.trim(), state, controller.signal)
        : mockProposal(text, state);
      if (!controller.signal.aborted) setResult(next);
    } catch (e) {
      if (!controller.signal.aborted)
        setResult(
          e instanceof DOMException && e.name === 'TimeoutError'
            ? '本機模型回應逾時。'
            : '無法連線至編舞服務，請確認後端已啟動。',
        );
    } finally {
      if (active.current === controller) {
        active.current = null;
        setLoading(false);
      }
    }
  }
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [history, loading]);
  const error = stale
    ? '編排資料已變更，請重新提出需求。'
    : typeof proposal === 'string'
      ? proposal
      : null;
  function close(message: string) {
    append(message);
    setQuery(null);
  }
  return (
    <div className="mock-chat">
      <div ref={log} role="log" aria-label="編舞對話" className="chat-log">
        <div>
          {local
            ? '請指定每排人數，例如「前排三人、中排五人、後排三人」。間距沿用目前設定或預設值。'
            : '模擬模式，支援三排隊形和前排兩側鏡像。'}
        </div>
        {history.map((item, i) => (
          <div key={i} className={item.user ? 'chat-user' : ''}>
            <strong>{item.user ? '你' : '助理'}</strong> {item.text}
          </div>
        ))}
        {loading && (
          <div>
            正在準備提案…{' '}
            <button
              onClick={() => {
                active.current?.abort();
                active.current = null;
                setLoading(false);
                close('已取消請求。');
              }}
            >
              取消
            </button>
          </div>
        )}
      </div>
      {error && <div role="alert">{error}</div>}
      {proposal && typeof proposal !== 'string' && (
        <div className="chat-proposal">
          <strong>編排提案</strong>
          <div>{proposal.summary}</div>
          <div className="assistant-actions">
            <button onClick={() => close('已取消提案。')}>取消</button>
            <button
              className="primary"
              onClick={() => {
                onCommands(proposal.commands);
                close('已送出指令。' + proposal.summary);
              }}
            >
              確認套用
            </button>
          </div>
        </div>
      )}
      <div className="assistant-presets">
        {(local ? ['3・5・3', '4・3・4'] : ['3・5・3', '4・3・4', '前排兩側鏡像']).map((label) => (
          <button
            key={label}
            disabled={loading || (!!query && !error)}
            onClick={() => void send(local ? '排成' + label.replaceAll('・', '、') : label)}
          >
            {label}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <input
          aria-label="編舞需求"
          placeholder="輸入編舞需求"
          maxLength={200}
          disabled={!!query && !error}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className="assistant-actions">
          <button type="button" disabled>
            <Mic size={14} />
            語音開發中
          </button>
          <button className="primary" disabled={loading || !draft.trim() || (!!query && !error)}>
            <Send size={14} />
            傳送
          </button>
        </div>
      </form>
    </div>
  );
}
