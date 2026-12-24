import { MotionClipSchema, ProjectSchema } from '@prestage/shared';
import type { ApiResponse, MotionClip, Project, ProjectState } from '@prestage/shared';
import { z } from 'zod';
export type Mode = 'mock' | 'database';
async function request<T>(path: string, method = 'GET', body?: unknown): Promise<ApiResponse<T>> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result: unknown = await response.json();
  if (!response.ok) {
    const error = z
      .object({ error: z.object({ message: z.string(), code: z.string() }) })
      .safeParse(result);
    throw new Error(error.success ? error.data.error.message : '後端請求失敗，請稍後重試。');
  }
  return result as ApiResponse<T>;
}
export const projectApi = {
  async health() {
    return request<{ connected: boolean; message: string }>('/health/database');
  },
  async list() {
    const r = await request<Project[]>('/projects');
    return { ...r, data: z.array(ProjectSchema).parse(r.data) };
  },
  async get(id: string) {
    const r = await request<Project>(`/projects/${id}`);
    return { ...r, data: ProjectSchema.parse(r.data) };
  },
  async create(name: string, state: ProjectState) {
    const r = await request<Project>('/projects', 'POST', { name, state });
    return { ...r, data: ProjectSchema.parse(r.data) };
  },
  async save(project: Project) {
    const r = await request<Project>(`/projects/${project.id}/state`, 'PUT', {
      expectedVersion: project.stateVersion,
      name: project.name,
      state: project.state,
    });
    return { ...r, data: ProjectSchema.parse(r.data) };
  },
  async rename(project: Project) {
    const r = await request<Project>(`/projects/${project.id}`, 'PATCH', {
      expectedVersion: project.stateVersion,
      name: project.name,
    });
    return { ...r, data: ProjectSchema.parse(r.data) };
  },
  async motions() {
    const r = await request<MotionClip[]>('/motions');
    return { ...r, data: z.array(MotionClipSchema).parse(r.data) };
  },
  async addMotion(clip: MotionClip) {
    return request<MotionClip>('/motions', 'POST', clip);
  },
};
