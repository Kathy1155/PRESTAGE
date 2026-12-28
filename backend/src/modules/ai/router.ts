import { Router } from 'express';
import { z } from 'zod';
import { ProjectStateSchema } from '@prestage/shared';
import { proposeFormation } from './ollama.js';

const input = z.strictObject({
  text: z.string().trim().min(1).max(200),
  state: ProjectStateSchema,
  conversationId: z.string().trim().min(1).max(128).optional(),
});

export function aiRouter(mode: 'mock' | 'database') {
  const router = Router();
  router.post('/choreography', async (req, res) => {
    const { text, state, conversationId } = input.parse(req.body);
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const commands = await proposeFormation(text, state, controller.signal);
    if (!res.destroyed)
      res.json({
        data: { commands, conversationId: conversationId ?? crypto.randomUUID() },
        meta: { mode },
      });
  });
  return router;
}
