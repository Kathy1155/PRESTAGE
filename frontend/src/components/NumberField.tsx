import { useState } from 'react';
export function NumberField({
  label,
  value,
  onCommit,
  step = 0.1,
  min,
  max,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
}) {
  const [draft, setDraft] = useState(String(value));
  // key 隨外部值改變，保留輸入期間的小數與負號，失焦才提交至引擎。
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        value={draft}
        step={step}
        min={min}
        max={max}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const next = Number(draft);
          if (draft.trim() && Number.isFinite(next)) onCommit(next);
          setDraft(String(value));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  );
}
