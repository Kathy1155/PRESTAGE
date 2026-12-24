import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createMockMotion, createMockState, DEV_WORKSPACE_ID, DEV_USER_ID } from '@prestage/shared';
import { createApp } from './app.js';
import { MemoryMotionRepository, MemoryProjectRepository } from './database/memory.js';
describe('本機 API 與 Repository 合約', () => {
  let projects: MemoryProjectRepository, motions: MemoryMotionRepository;
  let app: ReturnType<typeof createApp>;
  beforeEach(async () => {
    projects = new MemoryProjectRepository();
    motions = new MemoryMotionRepository();
    await motions.create(DEV_WORKSPACE_ID, createMockMotion());
    app = createApp({ projects, motions, mode: 'mock', databaseHealth: async () => false });
  });
  const create = () =>
    request(app).post('/api/projects').send({ name: 'API 測試', state: createMockState() });
  it('健康檢查清楚標示 Mock，未偽稱資料庫連線', async () => {
    expect((await request(app).get('/api/health')).status).toBe(200);
    const r = await request(app).get('/api/health/database');
    expect(r.body.data.connected).toBe(false);
    expect(r.body.meta.mode).toBe('mock');
  });
  it('專案 CRUD、名稱與狀態原子儲存、版本衝突及刪除', async () => {
    const created = await create();
    expect(created.status).toBe(201);
    const id: string = created.body.data.id;
    expect((await request(app).get('/api/projects')).body.data).toHaveLength(1);
    expect(
      (await request(app).get(`/api/projects/${id}/state`)).body.data.state.dancers,
    ).toHaveLength(11);
    const state = createMockState();
    state.dancers[0]!.height = 1.9;
    const updated = await request(app)
      .put(`/api/projects/${id}/state`)
      .send({ name: '新名稱', expectedVersion: 1, state });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({ name: '新名稱', stateVersion: 2 });
    const stale = await request(app)
      .put(`/api/projects/${id}/state`)
      .send({ expectedVersion: 1, state });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    const renamed = await request(app)
      .patch(`/api/projects/${id}`)
      .send({ name: '重新命名', expectedVersion: 2 });
    expect(renamed.body.data.stateVersion).toBe(3);
    expect((await request(app).get(`/api/projects/${id}`)).body.data.state.dancers[0].height).toBe(
      1.9,
    );
    expect((await request(app).delete(`/api/projects/${id}`)).status).toBe(204);
    expect((await request(app).get(`/api/projects/${id}`)).status).toBe(404);
  });
  it('固定身分不接受任意 workspaceId，其他工作空間資料不可讀取', async () => {
    const other = await projects.create(
      crypto.randomUUID(),
      DEV_USER_ID,
      '其他工作空間',
      createMockState(),
    );
    expect((await request(app).get(`/api/projects/${other.id}`)).status).toBe(404);
    expect((await request(app).delete(`/api/projects/${other.id}`)).status).toBe(404);
    expect(
      (
        await request(app)
          .post('/api/projects')
          .send({ name: '越權', workspaceId: crypto.randomUUID(), state: createMockState() })
      ).status,
    ).toBe(400);
    expect((await request(app).get('/api/projects?workspaceId=other')).body.data).toEqual([]);
  });
  it('拒絕不存在素材、非法 UUID 與未知欄位', async () => {
    const state = createMockState();
    state.motionIds.push(crypto.randomUUID());
    expect((await request(app).post('/api/projects').send({ name: '無效', state })).status).toBe(
      400,
    );
    expect((await request(app).get('/api/projects/invalid')).status).toBe(400);
    expect((await request(app).get('/api/unknown')).status).toBe(404);
  });
  it('動作素材建立、讀取與 ID 衝突不覆寫', async () => {
    const motion = { ...createMockMotion(), id: crypto.randomUUID() };
    expect((await request(app).post('/api/motions').send(motion)).status).toBe(201);
    expect((await request(app).get(`/api/motions/${motion.id}`)).body.data.id).toBe(motion.id);
    expect((await request(app).post('/api/motions').send(motion)).status).toBe(409);
    expect((await request(app).get('/api/motions')).body.data).toHaveLength(2);
  });
  it('未實作 AI 與語音回傳 501，不需要 API Key', async () => {
    expect(
      (await request(app).post('/api/choreography').send({ text: '前四中三後四' })).status,
    ).toBe(501);
    expect((await request(app).post('/api/transcribe').send({})).status).toBe(501);
  });
  it('拒絕跨站來源與過大請求，例外不洩漏連線資訊', async () => {
    expect(
      (await request(app).post('/api/projects').set('Origin', 'https://example.com').send({}))
        .status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/projects')
          .send({ data: 'x'.repeat(3 * 1024 * 1024) })
      ).status,
    ).toBe(413);
    const broken = createApp({
      projects,
      motions,
      mode: 'database',
      databaseHealth: async () => {
        throw new Error('postgresql://secret');
      },
    });
    const health = await request(broken).get('/api/health/database');
    expect(health.status).toBe(503);
    expect(health.text).not.toContain('secret');
  });
  it('並發舊版本更新只有一筆成功', async () => {
    const p = await projects.create(DEV_WORKSPACE_ID, DEV_USER_ID, '並發', createMockState());
    const results = await Promise.allSettled([
      projects.update(DEV_WORKSPACE_ID, p.id, 1, { name: '甲' }),
      projects.update(DEV_WORKSPACE_ID, p.id, 1, { name: '乙' }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await projects.get(DEV_WORKSPACE_ID, p.id)).stateVersion).toBe(2);
  });
});
