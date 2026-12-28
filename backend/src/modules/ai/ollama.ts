import { z } from 'zod';
import { CommandBatchSchema, ProjectStateSchema, type ProjectState } from '@prestage/shared';
import { AppError } from '../../middleware/errors.js';

const intent = z.strictObject({ rows: z.array(z.number().int().min(1).max(100)).max(20) });
const responseSchema = z.object({
  done: z.literal(true),
  done_reason: z.literal('stop').optional(),
  message: z.object({ content: z.string().max(2048) }),
});
let busy = false;

export function formationCommands(output: unknown, state: ProjectState) {
  const parsed = intent.safeParse(output);
  if (!parsed.success)
    throw new AppError(502, 'INVALID_AI_OUTPUT', '模型回覆格式有誤，請重新送出。');
  const { rows } = parsed.data;
  if (!rows.length) throw new AppError(422, 'NEED_ROWS', '請說明由前到後每排各有幾人。');
  const total = rows.reduce((a, b) => a + b, 0);
  if (total !== state.dancers.length)
    throw new AppError(
      422,
      'COUNT_MISMATCH',
      `目前有 ${state.dancers.length} 人，但提案合計 ${total} 人，請確認每排人數。`,
    );
  const spacingX = state.formation?.spacingX ?? 1.8;
  const spacingZ = state.formation?.spacingZ ?? 2;
  if (
    (Math.max(...rows) - 1) * spacingX > state.stage.width ||
    (rows.length - 1) * spacingZ > state.stage.depth
  )
    throw new AppError(422, 'OUT_OF_STAGE', '依目前間距會超出舞台，請重新分配人數。');
  return CommandBatchSchema.parse([{ type: 'setFormation', rows, spacingX, spacingZ }]);
}

export async function proposeFormation(input: string, project: ProjectState, signal?: AbortSignal) {
  const text = z.string().trim().min(1).max(200).parse(input);
  const state = ProjectStateSchema.parse(project);
  if (busy) throw new AppError(429, 'AI_BUSY', '本機模型正在處理其他需求，請稍後再試。');
  const timeout = AbortSignal.timeout(45000);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  busy = true;
  try {
    const response = await fetch('http://127.0.0.1:11434/api/chat', {
      method: 'POST',
      redirect: 'error',
      signal: stop,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'qwen3:4b',
        stream: false,
        think: false,
        format: z.toJSONSchema(intent),
        options: { temperature: 0, num_ctx: 2048, num_predict: 128 },
        messages: [
          {
            role: 'system',
            content:
              '你是團舞隊形資料擷取工具。只擷取使用者明確要求的各排人數，按前排到後排順序填入 rows。將中文數字轉成整數。不要包含總人數，不得自行補人或修正數字。若未指定各排人數、否定、詢問或其他操作，回傳空陣列。',
          },
          { role: 'user', content: text },
        ],
      }),
    });
    if (!response.ok)
      throw new AppError(
        503,
        'MODEL_UNAVAILABLE',
        response.status === 404 ? '找不到本機 qwen3:4b 模型。' : '本機模型暫時無法使用。',
      );
    const result = responseSchema.parse(await response.json());
    return formationCommands(JSON.parse(result.message.content), state);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (stop.aborted)
      throw new AppError(
        408,
        'AI_ABORTED',
        timeout.aborted ? '本機模型回應逾時。' : '已取消本機推論。',
      );
    if (error instanceof TypeError)
      throw new AppError(503, 'AI_OFFLINE', '無法連線，請確認 Ollama 已啟動。');
    throw new AppError(502, 'INVALID_AI_OUTPUT', '模型回覆不完整，請重新送出。');
  } finally {
    busy = false;
  }
}
