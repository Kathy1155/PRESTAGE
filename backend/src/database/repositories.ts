import type { MotionClip, Project, ProjectState } from '@prestage/shared';
export interface ProjectRepository {
  list(workspaceId: string): Promise<Project[]>;
  get(workspaceId: string, id: string): Promise<Project>;
  create(workspaceId: string, userId: string, name: string, state: ProjectState): Promise<Project>;
  update(
    workspaceId: string,
    id: string,
    expectedVersion: number,
    changes: { name?: string; state?: ProjectState },
  ): Promise<Project>;
  delete(workspaceId: string, id: string): Promise<void>;
}
export interface MotionRepository {
  list(workspaceId: string): Promise<MotionClip[]>;
  get(workspaceId: string, id: string): Promise<MotionClip>;
  create(workspaceId: string, motion: MotionClip): Promise<MotionClip>;
}
