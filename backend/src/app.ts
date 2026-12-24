import express from 'express';
import { createApi } from './routes/api.js';
import type { ApiDependencies } from './routes/api.js';
import { AppError, errorHandler } from './middleware/errors.js';
export function createApp(deps: ApiDependencies) {
  const app = express();
  app.disable('x-powered-by');
  // 防止瀏覽器從其他網站呼叫未完成認證的本機開發 API。
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && !['http://localhost:5173', 'http://127.0.0.1:5173'].includes(origin))
      throw new AppError(403, 'ORIGIN_DENIED', '此開發 API 僅允許本機編輯器使用。');
    const host = req.hostname;
    if (!['localhost', '127.0.0.1', '[::1]'].includes(host))
      throw new AppError(403, 'HOST_DENIED', '此開發 API 僅允許本機存取。');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(express.json({ limit: '3mb' }));
  app.use('/api', createApi(deps));
  app.use(() => {
    throw new AppError(404, 'NOT_FOUND', '找不到此 API 路徑。');
  });
  app.use(errorHandler);
  return app;
}
