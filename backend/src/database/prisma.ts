import { PrismaClient, Prisma } from '@prisma/client';
import { MotionClipSchema, ProjectStateSchema } from '@prestage/shared';
import type { ProjectState, MotionClip, Project } from '@prestage/shared';
import type { ProjectRepository, MotionRepository } from './repositories.js';
import { conflict, notFound, AppError } from '../middleware/errors.js';
export const createPrisma = () => new PrismaClient({ log: [] });
const asJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const include = { state: true } as const;
type Row = Prisma.ProjectGetPayload<{ include: typeof include }>;
function toProject(row: Row): Project {
  if (!row.state) throw new AppError(503, 'INVALID_STATE', '專案狀態資料不完整。');
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    stateVersion: row.state.stateVersion,
    state: ProjectStateSchema.parse(row.state.data),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
export class PrismaProjectRepository implements ProjectRepository {
  constructor(private db: PrismaClient) {}
  async list(workspaceId: string) {
    return (
      await this.db.project.findMany({
        where: { workspaceId },
        include,
        orderBy: { updatedAt: 'desc' },
      })
    ).map(toProject);
  }
  async get(workspaceId: string, id: string) {
    const row = await this.db.project.findFirst({ where: { id, workspaceId }, include });
    if (!row) throw notFound();
    return toProject(row);
  }
  async create(workspaceId: string, userId: string, name: string, state: ProjectState) {
    return toProject(
      await this.db.project.create({
        data: {
          workspaceId,
          createdById: userId,
          name,
          state: { create: { data: asJson(state), formatVersion: state.formatVersion } },
        },
        include,
      }),
    );
  }
  async update(
    workspaceId: string,
    id: string,
    expectedVersion: number,
    changes: { name?: string; state?: ProjectState },
  ) {
    return this.db.$transaction(async (tx) => {
      if (!(await tx.project.findFirst({ where: { id, workspaceId }, select: { id: true } })))
        throw notFound();
      const updated = await tx.projectState.updateMany({
        where: { projectId: id, stateVersion: expectedVersion, project: { workspaceId } },
        data: {
          stateVersion: { increment: 1 },
          ...(changes.state
            ? { data: asJson(changes.state), formatVersion: changes.state.formatVersion }
            : {}),
        },
      });
      if (updated.count !== 1) throw conflict();
      return toProject(
        await tx.project.update({
          where: { id },
          data: { name: changes.name, updatedAt: new Date() },
          include,
        }),
      );
    });
  }
  async delete(workspaceId: string, id: string) {
    const deleted = await this.db.project.deleteMany({ where: { id, workspaceId } });
    if (!deleted.count) throw notFound();
  }
}
export class PrismaMotionRepository implements MotionRepository {
  constructor(private db: PrismaClient) {}
  async list(workspaceId: string) {
    return (
      await this.db.motionAsset.findMany({ where: { workspaceId }, orderBy: { createdAt: 'desc' } })
    ).map((row) => MotionClipSchema.parse(row.data));
  }
  async get(workspaceId: string, id: string) {
    const row = await this.db.motionAsset.findFirst({ where: { id, workspaceId } });
    if (!row) throw notFound();
    return MotionClipSchema.parse(row.data);
  }
  async create(workspaceId: string, clip: MotionClip) {
    try {
      await this.db.motionAsset.create({
        data: {
          id: clip.id,
          workspaceId,
          name: clip.name,
          source: clip.source === 'mock' ? 'MOCK' : 'CAPTURE',
          durationMs: clip.durationMs,
          sizeBytes: Buffer.byteLength(JSON.stringify(clip)),
          data: asJson(clip),
        },
      });
      return clip;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new AppError(409, 'MOTION_EXISTS', '動作素材 ID 已存在。');
      throw error;
    }
  }
}
