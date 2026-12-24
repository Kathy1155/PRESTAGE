import { ProjectBundleSchema } from '@prestage/shared';
import type { ProjectBundle } from '@prestage/shared';
export const MAX_PROJECT_FILE_BYTES = 10 * 1024 * 1024;
export function parseProjectFile(text: string): ProjectBundle {
  if (new TextEncoder().encode(text).byteLength > MAX_PROJECT_FILE_BYTES)
    throw new Error('專案檔案最多 10 MiB。');
  return ProjectBundleSchema.parse(JSON.parse(text));
}
export function downloadProject(bundle: ProjectBundle) {
  const checked = ProjectBundleSchema.parse(bundle);
  const text = JSON.stringify(checked, null, 2);
  if (new TextEncoder().encode(text).byteLength > MAX_PROJECT_FILE_BYTES)
    throw new Error('專案檔案超過 10 MiB，請減少素材。');
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'prestage-project.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
