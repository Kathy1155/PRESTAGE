import { expect, it } from 'vitest';
import { parseProjectFile, MAX_PROJECT_FILE_BYTES } from './files';
import { createMockState, createMockMotion, DEV_WORKSPACE_ID } from '@prestage/shared';
it('完整 JSON 交換可還原站位、鏡像、時間差與短素材', () => {
  const state = createMockState();
  state.dancers[0]!.mirrored = true;
  state.dancers[0]!.offsetMs = 300;
  const now = new Date().toISOString();
  const bundle = {
    format: 'prestage-project',
    version: 1,
    project: {
      id: crypto.randomUUID(),
      workspaceId: DEV_WORKSPACE_ID,
      name: '交換測試',
      stateVersion: 3,
      state,
      createdAt: now,
      updatedAt: now,
    },
    motions: [createMockMotion()],
  };
  expect(parseProjectFile(JSON.stringify(bundle))).toEqual(bundle);
});
it('匯入拒絕任意 JSON 及超大檔案', () => {
  expect(() => parseProjectFile('{"arbitrary":true}')).toThrow();
  expect(() => parseProjectFile(' '.repeat(MAX_PROJECT_FILE_BYTES + 1))).toThrow('10 MiB');
});
