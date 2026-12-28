import { afterEach, expect, it, vi } from 'vitest';
import { createMockState } from '@prestage/shared';
import { formationCommands, proposeFormation } from './ollama.js';
import request from 'supertest';
import { createApp } from '../../app.js';
import { MemoryMotionRepository, MemoryProjectRepository } from '../../database/memory.js';
afterEach(() => {
  vi.unstubAllGlobals();
});
it('只傳需求文字，保留原始狀態和間距', async () => {
  const state = createMockState(),
    original = structuredClone(state);
  const request = vi
    .fn()
    .mockResolvedValue(Response.json({ done: true, message: { content: '{"rows":[3,5,3]}' } }));
  vi.stubGlobal('fetch', request);
  expect(await proposeFormation('排成三五三', state)).toEqual([
    { type: 'setFormation', rows: [3, 5, 3], spacingX: 1.8, spacingZ: 2 },
  ]);
  expect(request.mock.calls[0]?.[1].body).not.toContain(state.dancers[0]!.id);
  expect(state).toEqual(original);
});
it.each([
  { rows: [] },
  { rows: [6, 6] },
  { rows: [11] },
  { rows: [4, 3, 4], code: '拒絕' },
  { rows: [0, 11] },
])('拒絕不合法提案 %j', (output) => {
  expect(() => formationCommands(output, createMockState())).toThrow();
});
it('離線、無效 JSON 和取消都不會產生指令', async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(new TypeError())
    .mockResolvedValueOnce(Response.json({ done: true, message: { content: '?' } }))
    .mockRejectedValueOnce(new Error());
  vi.stubGlobal('fetch', request);
  for (const code of ['AI_OFFLINE', 'INVALID_AI_OUTPUT', 'AI_ABORTED']) {
    await expect(
      proposeFormation(
        '排成三排',
        createMockState(),
        code === 'AI_ABORTED' ? AbortSignal.abort() : undefined,
      ),
    ).rejects.toMatchObject({ code });
  }
  expect(request).toHaveBeenCalledTimes(3);
});
it('編舞 API 只回傳提案，拒絕額外工作空間欄位', async () => {
  const app = createApp({
    projects: new MemoryProjectRepository(),
    motions: new MemoryMotionRepository(),
    mode: 'mock',
    databaseHealth: async () => false,
  });
  const model = vi
    .fn()
    .mockResolvedValue(Response.json({ done: true, message: { content: '{"rows":[3,5,3]}' } }));
  vi.stubGlobal('fetch', model);
  const input = { state: createMockState(), text: '排成3、5、3', conversationId: 'test' };
  await request(app)
    .post('/api/choreography')
    .send({ ...input, workspaceId: crypto.randomUUID() })
    .expect(400);
  const res = await request(app).post('/api/choreography').send(input).expect(200);
  expect(res.body).toMatchObject({
    data: { conversationId: 'test', commands: [{ type: 'setFormation', rows: [3, 5, 3] }] },
    meta: { mode: 'mock' },
  });
  expect(model).toHaveBeenCalledTimes(1);
  expect((await request(app).get('/api/projects')).body.data).toEqual([]);
});
