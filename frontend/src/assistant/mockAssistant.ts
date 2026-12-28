import { CommandBatchSchema, type ProjectState } from '@prestage/shared';

export function mockProposal(input: string, state: ProjectState) {
  const text = input
    .normalize('NFKC')
    .replace(/\s/g, '')
    .replace(/[。!！]$/, '');
  if (text === '前排兩側鏡像') {
    const z = Math.max(...state.dancers.map((d) => d.position.z));
    const front = state.dancers
      .filter((d) => d.position.z === z)
      .sort((a, b) => a.position.x - b.position.x);
    const left = front.at(0),
      right = front.at(-1);
    if (
      !left ||
      !right ||
      left.position.x === right.position.x ||
      front[1]?.position.x === left.position.x ||
      front.at(-2)?.position.x === right.position.x
    )
      return '無法區分前排兩側，請先調整站位。';
    return {
      summary: `開啟前排「${left.name}」和「${right.name}」的動作鏡像，站位不變。`,
      commands: CommandBatchSchema.parse([
        { type: 'setMirror', dancerIds: [left.id, right.id], mirrored: true },
      ]),
    };
  }
  const match = text.match(
    /^(?:請)?(?:幫我)?(?:把(\d+)個?人)?(?:改成|排成)?(?:前排?)?(\d{1,3})人?(?:[,、・]|(?=中))(?:中排?)?(\d{1,3})人?(?:[,、・]|(?=後))(?:後排?)?(\d{1,3})人?$/,
  );
  if (!match) return '模擬模式支援三排人數和前排兩側鏡像。請試試「排成 3、5、3」。';
  const rows = match.slice(2).map(Number);
  const total = rows.reduce((a, b) => a + b, 0);
  if (match[1] && Number(match[1]) !== total) return '指定的總人數與三排人數不一致。';
  if (total !== state.dancers.length)
    return `目前有 ${state.dancers.length} 位舞者，三排合計 ${total} 人，請調整人數。`;
  const spacingX = state.formation?.spacingX ?? 1.8,
    spacingZ = state.formation?.spacingZ ?? 2;
  const result = CommandBatchSchema.safeParse([{ type: 'setFormation', rows, spacingX, spacingZ }]);
  if (!result.success) return '每排至少需要一位舞者。';
  if ((Math.max(...rows) - 1) * spacingX > state.stage.width || 2 * spacingZ > state.stage.depth)
    return '依目前間距會超出舞台，請調整隊形或舞台尺寸。';
  return {
    summary: `共 ${total} 人，前排 ${rows[0]} 人、中排 ${rows[1]} 人、後排 ${rows[2]} 人。左右間距 ${spacingX} 公尺，前後間距 ${spacingZ} 公尺。`,
    commands: result.data,
  };
}
