import { useRef } from 'react';
import type { Dancer, MotionClip, Stage, Vector3 } from '@prestage/shared';
export interface StageViewerProps {
  stage: Stage;
  dancers: Dancer[];
  motions: MotionClip[];
  playback: { playing: boolean; currentTimeMs: number; durationMs: number };
  selectedDancerId: string | null;
  onSelectDancer: (id: string) => void;
  onMoveDancer: (event: { dancerId: string; position: Vector3 }) => void;
  onViewChange: (view: Stage['view']) => void;
}
// B 可直接以 Three.js 替換此元件，維持相同 props；目前為可操作的 2D 俯視預覽。
export function StageViewer({
  stage,
  dancers,
  selectedDancerId,
  onSelectDancer,
  onMoveDancer,
}: StageViewerProps) {
  const ref = useRef<SVGSVGElement>(null);
  const scale = 40,
    pad = 36,
    width = stage.width * scale,
    depth = stage.depth * scale;
  return (
    <svg
      ref={ref}
      className="stage-svg"
      viewBox={`0 0 ${width + pad * 2} ${depth + pad * 2 + 30}`}
      role="group"
      aria-label="舞台俯視圖，點選舞者後可點擊舞台修改位置"
    >
      <defs>
        <pattern id="grid" width={scale} height={scale} patternUnits="userSpaceOnUse">
          <path
            d={`M ${scale} 0 L 0 0 0 ${scale}`}
            fill="none"
            stroke="var(--card)"
            strokeOpacity="0.10"
            strokeWidth="1"
          />
        </pattern>
      </defs>
      <rect
        x={pad}
        y={pad}
        width={width}
        height={depth}
        rx="3"
        fill="var(--stage-floor)"
        stroke="var(--stage-outline)"
      />
      <rect
        x={pad}
        y={pad}
        width={width}
        height={depth}
        fill="url(#grid)"
        onClick={(event) => {
          if (!selectedDancerId || !ref.current) return;
          const point = ref.current.createSVGPoint();
          point.x = event.clientX;
          point.y = event.clientY;
          const matrix = ref.current.getScreenCTM();
          if (!matrix) return;
          const local = point.matrixTransform(matrix.inverse());
          onMoveDancer({
            dancerId: selectedDancerId,
            position: {
              x: Math.round(((local.x - pad) / scale - stage.width / 2) * 100) / 100,
              y: 0,
              z: Math.round(((local.y - pad) / scale - stage.depth / 2) * 100) / 100,
            },
          });
        }}
      />
      <line
        x1={pad + width / 2}
        x2={pad + width / 2}
        y1={pad}
        y2={pad + depth}
        stroke="var(--stage-centerline)"
        strokeOpacity=".4"
        strokeDasharray="4 6"
        pointerEvents="none"
      />
      <text x={pad + width / 2} y={20} textAnchor="middle" className="stage-label">
        後台 −Z
      </text>
      <text x={pad + width / 2} y={pad + depth + 27} textAnchor="middle" className="stage-label">
        觀眾 / 評審 +Z
      </text>
      {dancers.map((dancer, i) => {
        const x = pad + (dancer.position.x + stage.width / 2) * scale,
          y = pad + (dancer.position.z + stage.depth / 2) * scale;
        const selected = dancer.id === selectedDancerId;
        return (
          <g
            key={dancer.id}
            transform={`translate(${x} ${y})`}
            tabIndex={0}
            role="button"
            aria-label={`${dancer.name}，X ${dancer.position.x}，Z ${dancer.position.z}`}
            onClick={() => onSelectDancer(dancer.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectDancer(dancer.id);
              }
            }}
            className="dancer-marker"
          >
            {selected && (
              <circle r="22" fill="none" stroke="var(--marker-ring)" strokeDasharray="3 3" />
            )}
            <circle
              r={12 + (dancer.height - 1.5) * 5}
              fill={selected ? 'var(--marker-selected)' : 'var(--marker-fill)'}
              stroke={selected ? 'var(--marker-stroke-selected)' : 'var(--marker-stroke)'}
              strokeWidth="1.5"
            />
            <path
              d="M -4 17 L 0 23 L 4 17"
              fill={selected ? 'var(--marker-facing-selected)' : 'var(--marker-facing)'}
              transform={`rotate(${-dancer.facing})`}
            />
            <text
              y="4"
              textAnchor="middle"
              fontSize="10"
              fill="var(--marker-text)"
              fontWeight="700"
            >
              {String(i + 1).padStart(2, '0')}
            </text>
            {dancer.mirrored && (
              <text x="17" y="-13" fill="var(--marker-mirror)" fontSize="10">
                鏡
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
