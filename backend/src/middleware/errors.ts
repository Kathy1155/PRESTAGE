import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const notFound = () => new AppError(404, 'NOT_FOUND', '找不到指定的資料。');
export const conflict = () =>
  new AppError(409, 'VERSION_CONFLICT', '此專案已有較新的版本，請重新開啟後再編輯。');
export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (error instanceof AppError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  if (error instanceof ZodError || error instanceof SyntaxError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: '資料格式不符，請確認欄位、素材參照及舞台範圍。',
      },
    });
    return;
  }
  if (typeof error === 'object' && error && 'type' in error && error.type === 'entity.too.large') {
    res
      .status(413)
      .json({ error: { code: 'PAYLOAD_TOO_LARGE', message: '請求資料超過大小限制。' } });
    return;
  }
  // 不輸出原始例外，避免 Prisma 連線參數及私人資料進入日誌。
  res.status(503).json({
    error: { code: 'SERVICE_UNAVAILABLE', message: '服務暫時無法使用，請確認後端與資料庫設定。' },
  });
};
