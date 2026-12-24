import { z } from 'zod';
import { finite } from './stage.js';
export const FormationInputSchema = z
  .object({
    rows: z.array(z.number().int().min(1).max(100)).min(1).max(20),
    spacingX: finite.min(0.3).max(10),
    spacingZ: finite.min(0.3).max(10),
  })
  .strict();
export const FormationSchema = FormationInputSchema.extend({
  id: z.string().uuid(),
  name: z.string().min(1).max(100),
});
export type Formation = z.infer<typeof FormationSchema>;
