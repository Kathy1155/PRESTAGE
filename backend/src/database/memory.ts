import { randomUUID } from 'node:crypto';
import type { MotionClip, Project, ProjectState } from '@prestage/shared';
import type { MotionRepository, ProjectRepository } from './repositories.js';
import { conflict, notFound, AppError } from '../middleware/errors.js';
export class MemoryProjectRepository implements ProjectRepository {
  private records = new Map<string, Project>();
  async list(workspaceId: string) {
    return structuredClone([...this.records.values()].filter((p) => p.workspaceId === workspaceId));
  }
  async get(workspaceId: string, id: string) {
    const p = this.records.get(id);
    if (!p || p.workspaceId !== workspaceId) throw notFound();
    return structuredClone(p);
  }
  async create(workspaceId: string, _userId: string, name: string, state: ProjectState) {
    const now = new Date().toISOString();
    const project: Project = {
      id: randomUUID(),
      workspaceId,
      name,
      stateVersion: 1,
      state: structuredClone(state),
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(project.id, project);
    return structuredClone(project);
  }
  async update(
    workspaceId: string,
    id: string,
    expectedVersion: number,
    changes: { name?: string; state?: ProjectState },
  ) {
    const project = await this.get(workspaceId, id);
    // 取得快照後再確認 Map 中版本，模擬資料庫原子 compare-and-swap。
    if (this.records.get(id)?.stateVersion !== expectedVersion) throw conflict();
    const next = {
      ...project,
      ...structuredClone(changes),
      stateVersion: expectedVersion + 1,
      updatedAt: new Date().toISOString(),
    };
    this.records.set(id, next);
    return structuredClone(next);
  }
  async delete(workspaceId: string, id: string) {
    await this.get(workspaceId, id);
    this.records.delete(id);
  }
}
export class MemoryMotionRepository implements MotionRepository {
  private records = new Map<string, { workspaceId: string; clip: MotionClip }>();
  async list(workspaceId: string) {
    return structuredClone(
      [...this.records.values()].filter((r) => r.workspaceId === workspaceId).map((r) => r.clip),
    );
  }
  async get(workspaceId: string, id: string) {
    const r = this.records.get(id);
    if (!r || r.workspaceId !== workspaceId) throw notFound();
    return structuredClone(r.clip);
  }
  async create(workspaceId: string, clip: MotionClip) {
    if (this.records.has(clip.id))
      throw new AppError(409, 'MOTION_EXISTS', '動作素材 ID 已存在，請使用既有素材或建立新的 ID。');
    this.records.set(clip.id, { workspaceId, clip: structuredClone(clip) });
    return structuredClone(clip);
  }
}
