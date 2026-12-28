import { expect, it } from 'vitest';
import { createMockState } from '@prestage/shared';
import { executeCommands } from '../engine/commands';
import { mockProposal } from './mockAssistant';
it('提案不改原狀，交給引擎後才改隊形', () => {
  const state = createMockState();
  const p = mockProposal('幫我把 11 個人排成前排 3 人、中排 5 人、後排 3 人。', state);
  if (typeof p === 'string') throw Error(p);
  expect(state).toEqual(createMockState());
  expect(executeCommands(state, p.commands).formation?.rows).toEqual([3, 5, 3]);
});
it('依站位找出兩側', () => {
  const state = createMockState();
  const p = mockProposal('前排兩側鏡像', state);
  if (typeof p === 'string') throw Error(p);
  expect(
    executeCommands(state, p.commands)
      .dancers.filter((d) => d.mirrored)
      .map((d) => d.name),
  ).toEqual(['舞者 01', '舞者 04']);
});
it.each(['4、4、4', '0、5、6', '1、9、1', '排成V字形', '不要排成3、5、3'])(
  '拒絕無效或不支援的要求 %s',
  (text) => {
    expect(typeof mockProposal(text, createMockState())).toBe('string');
  },
);
