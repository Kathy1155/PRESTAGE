import { CommandBatchSchema, type ProjectState } from '@prestage/shared';

export async function localProposal(text: string, state: ProjectState, signal: AbortSignal) {
  const response = await fetch('/api/choreography', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, state }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(50000)]),
  });
  const result = await response.json();
  if (!response.ok)
    return typeof result?.error?.message === 'string' ? result.error.message : '無法取得編排提案。';
  const parsed = CommandBatchSchema.safeParse(result?.data?.commands);
  const command = parsed.success ? parsed.data[0] : undefined;
  if (!parsed.success || parsed.data.length !== 1 || command?.type !== 'setFormation')
    return '模型指令格式錯誤，請重新送出。';
  const { rows, spacingX, spacingZ } = command;
  const total = rows.reduce((sum, n) => sum + n, 0);
  if (
    total !== state.dancers.length ||
    (Math.max(...rows) - 1) * spacingX > state.stage.width ||
    (rows.length - 1) * spacingZ > state.stage.depth
  )
    return '人數或舞台尺寸不符，請重新提出需求。';
  return {
    commands: parsed.data,
    summary: `共 ${total} 人，由前往後每排 ${rows.join('、')} 人。左右間距 ${spacingX} 公尺，前後間距 ${spacingZ} 公尺。`,
  };
}
