import { z } from 'zod';
import { DancerSchema } from './dancer.js';
import { FormationInputSchema } from './formation.js';
import { StageSchema, Vector3Schema } from './stage.js';
const dancerId = z.string().uuid();
export const AICommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('setFormation'), ...FormationInputSchema.shape }).strict(),
  z.object({ type: z.literal('addDancer'), dancer: DancerSchema }).strict(),
  z.object({ type: z.literal('removeDancer'), dancerId }).strict(),
  z.object({ type: z.literal('moveDancer'), dancerId, position: Vector3Schema }).strict(),
  z
    .object({
      type: z.literal('updateDancer'),
      dancerId,
      changes: DancerSchema.omit({ id: true, position: true }).partial(),
    })
    .strict(),
  z.object({ type: z.literal('setHeight'), dancerId, height: DancerSchema.shape.height }).strict(),
  z
    .object({
      type: z.literal('assignMotion'),
      dancerIds: z.array(dancerId).min(1).max(100),
      motionId: dancerId.nullable(),
    })
    .strict(),
  z
    .object({
      type: z.literal('setMirror'),
      dancerIds: z.array(dancerId).min(1).max(100),
      mirrored: z.boolean(),
    })
    .strict(),
  z
    .object({ type: z.literal('setOffset'), dancerId, offsetMs: DancerSchema.shape.offsetMs })
    .strict(),
  z.object({ type: z.literal('setStage'), stage: StageSchema }).strict(),
]);
export const CommandBatchSchema = z.array(AICommandSchema).min(1).max(100);
export type AICommand = z.infer<typeof AICommandSchema>;
