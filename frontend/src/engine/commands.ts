import { CommandBatchSchema, ProjectStateSchema } from '@prestage/shared';
import type { AICommand, Dancer, ProjectState } from '@prestage/shared';
function findDancer(state: ProjectState, id: string): Dancer {
  const dancer = state.dancers.find((d) => d.id === id);
  if (!dancer) throw new Error('找不到指定的舞者。');
  return dancer;
}
export function executeCommands(input: ProjectState, commands: unknown): ProjectState {
  const batch = CommandBatchSchema.parse(commands);
  const state = structuredClone(ProjectStateSchema.parse(input));
  for (const command of batch) applyCommand(state, command);
  return ProjectStateSchema.parse(state);
}
function applyCommand(state: ProjectState, command: AICommand) {
  switch (command.type) {
    case 'setFormation': {
      if (command.rows.reduce((sum, n) => sum + n, 0) !== state.dancers.length)
        throw new Error('隊形總人數必須與目前舞者人數相同。');
      let index = 0;
      command.rows.forEach((count, row) => {
        for (let col = 0; col < count; col++) {
          state.dancers[index++]!.position = {
            x: (col - (count - 1) / 2) * command.spacingX,
            y: 0,
            z: ((command.rows.length - 1) / 2 - row) * command.spacingZ,
          };
        }
      });
      state.formation = {
        id: crypto.randomUUID(),
        name: command.rows.join('・'),
        rows: command.rows,
        spacingX: command.spacingX,
        spacingZ: command.spacingZ,
      };
      break;
    }
    case 'addDancer':
      state.dancers.push(command.dancer);
      state.formation = null;
      break;
    case 'removeDancer':
      findDancer(state, command.dancerId);
      state.dancers = state.dancers.filter((d) => d.id !== command.dancerId);
      state.timeline.keyframes = state.timeline.keyframes.filter(
        (key) => key.dancerId !== command.dancerId,
      );
      state.formation = null;
      break;
    case 'moveDancer':
      findDancer(state, command.dancerId).position = command.position;
      state.formation = null;
      break;
    case 'updateDancer':
      Object.assign(findDancer(state, command.dancerId), command.changes);
      break;
    case 'setHeight':
      findDancer(state, command.dancerId).height = command.height;
      break;
    case 'assignMotion':
      command.dancerIds.forEach((id) => {
        findDancer(state, id).motionId = command.motionId;
      });
      break;
    case 'setMirror':
      command.dancerIds.forEach((id) => {
        findDancer(state, id).mirrored = command.mirrored;
      });
      break;
    case 'setOffset':
      findDancer(state, command.dancerId).offsetMs = command.offsetMs;
      break;
    case 'setStage':
      state.stage = command.stage;
      break;
  }
}
export function createDancer(index: number): Dancer {
  return {
    id: crypto.randomUUID(),
    name: `舞者 ${String(index).padStart(2, '0')}`,
    height: 1.7,
    position: { x: 0, y: 0, z: 0 },
    facing: 0,
    motionId: null,
    mirrored: false,
    offsetMs: 0,
  };
}
