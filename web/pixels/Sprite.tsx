import { COLOURS, SPRITES, type SpriteName } from './sprites.js';

/** Draws a sprite as one SVG square per pixel. The extra .02 hides hairline gaps. Decoration only, so screen readers skip it. */
export function Sprite({ name, size }: { name: SpriteName; size: number }) {
  const rows: string[] = SPRITES[name];
  const width = rows[0]!.length;
  return (
    <svg className="sprite" viewBox={`0 0 ${width} ${rows.length}`} width={size} height={(size * rows.length) / width}
      shapeRendering="crispEdges" aria-hidden="true">
      {rows.flatMap((row, y) => [...row].map((letter, x) => letter !== '.' && (
        <rect key={`${x},${y}`} x={x} y={y} width={1.02} height={1.02} fill={COLOURS[letter]} className={letter === 'w' ? 'eye' : undefined} />
      )))}
    </svg>
  );
}
