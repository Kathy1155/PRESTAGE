import { Router } from 'express';
import { AppError } from '../../middleware/errors.js';
export const aiRouter = Router();
aiRouter.post('/choreography', () => {
  throw new AppError(501, 'NOT_IMPLEMENTED', 'AI 文字指令解析開發中，請使用介面的結構化測試指令。');
});
