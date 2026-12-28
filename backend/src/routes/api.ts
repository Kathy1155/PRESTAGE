import { Router } from 'express';
import { z } from 'zod';
import { ProjectStateSchema } from '@prestage/shared';
import type { ProjectRepository, MotionRepository } from '../database/repositories.js';
import { developmentIdentity } from '../modules/auth/development.js';
import { validateStateMotions } from '../modules/projects/service.js';
import { validateMotion } from '../modules/motions/service.js';
import { aiRouter } from '../modules/ai/router.js';
import { speechRouter } from '../modules/speech/router.js';
export interface ApiDependencies {
  projects: ProjectRepository;
  motions: MotionRepository;
  mode: 'mock' | 'database';
  databaseHealth: () => Promise<boolean>;
  authorize?: () => Promise<void>;
}
const version = z.number().int().positive();
const name = z.string().trim().min(1).max(100);
export function createApi(deps: ApiDependencies) {
  const router = Router();
  const ws = developmentIdentity.workspaceId;
  const wrap = <T>(data: T) => ({ data, meta: { mode: deps.mode } });
  router.get('/health', (_req, res) => {
    res.json(wrap({ status: 'ok' }));
  });
  router.get('/health/database', async (_req, res) => {
    const connected = deps.mode === 'database' && (await deps.databaseHealth().catch(() => false));
    res.status(connected || deps.mode === 'mock' ? 200 : 503).json(
      wrap({
        connected,
        status: connected ? 'connected' : deps.mode === 'mock' ? 'mock-no-database' : 'unavailable',
        message: connected
          ? '資料庫已連線。'
          : deps.mode === 'mock'
            ? 'Mock 記憶體模式，未驗證真實資料庫。'
            : '資料庫連線失敗，請在本機確認設定。',
      }),
    );
  });
  router.use(async (_req, _res, next) => {
    if (deps.authorize) await deps.authorize();
    next();
  });
  router.use('/projects/:id', (req, _res, next) => {
    z.string().uuid().parse(req.params.id);
    next();
  });
  router.get('/projects', async (_req, res) => {
    res.json(wrap(await deps.projects.list(ws)));
  });
  router.post('/projects', async (req, res) => {
    const body = z.object({ name, state: ProjectStateSchema }).strict().parse(req.body);
    await validateStateMotions(ws, body.state, deps.motions);
    res
      .status(201)
      .json(
        wrap(await deps.projects.create(ws, developmentIdentity.userId, body.name, body.state)),
      );
  });
  router.get('/projects/:id', async (req, res) => {
    res.json(wrap(await deps.projects.get(ws, req.params.id)));
  });
  router.patch('/projects/:id', async (req, res) => {
    const body = z.object({ name, expectedVersion: version }).strict().parse(req.body);
    res.json(
      wrap(
        await deps.projects.update(ws, req.params.id, body.expectedVersion, { name: body.name }),
      ),
    );
  });
  router.delete('/projects/:id', async (req, res) => {
    await deps.projects.delete(ws, req.params.id);
    res.status(204).end();
  });
  router.get('/projects/:id/state', async (req, res) => {
    const p = await deps.projects.get(ws, req.params.id);
    res.json(wrap({ state: p.state, stateVersion: p.stateVersion }));
  });
  router.put('/projects/:id/state', async (req, res) => {
    const body = z
      .object({ expectedVersion: version, name: name.optional(), state: ProjectStateSchema })
      .strict()
      .parse(req.body);
    await validateStateMotions(ws, body.state, deps.motions);
    res.json(
      wrap(
        await deps.projects.update(ws, req.params.id, body.expectedVersion, {
          state: body.state,
          name: body.name,
        }),
      ),
    );
  });
  router.get('/motions', async (_req, res) => {
    res.json(wrap(await deps.motions.list(ws)));
  });
  router.post('/motions', async (req, res) => {
    res.status(201).json(wrap(await deps.motions.create(ws, validateMotion(req.body))));
  });
  router.get('/motions/:id', async (req, res) => {
    res.json(wrap(await deps.motions.get(ws, z.string().uuid().parse(req.params.id))));
  });
  router.use(aiRouter(deps.mode), speechRouter);
  return router;
}
