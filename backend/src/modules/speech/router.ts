import { Router } from 'express';
import { AppError } from '../../middleware/errors.js';
export const speechRouter = Router();
speechRouter.post('/transcribe', () => {
  throw new AppError(501, 'NOT_IMPLEMENTED', '語音辨識開發中，尚未呼叫外部服務。');
});
