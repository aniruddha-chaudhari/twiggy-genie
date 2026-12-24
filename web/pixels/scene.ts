/**
 * The pixel street on the sign-in page. It is painted on a tiny canvas (one canvas pixel per
 * "big" pixel), and CSS stretches that canvas without smoothing.
 */
import { COLOURS, SPRITES, type SpriteName } from './sprites.js';

type Canvas = CanvasRenderingContext2D;

/** Each threshold decides which of two colours a pixel gets, so a blend becomes a dot pattern (ordered dithering). */
const DITHER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];

/** Fills rows top to bottom, blending through the colours with dither dots instead of a smooth gradient. */
function ditheredBands(c: Canvas, top: number, bottom: number, colours: string[]) {
  // The canvas is 1 pixel high while the page is being swapped, so the top can be above it.
  for (let y = Math.max(0, top); y < bottom; y++) {
    const position = ((y - top) / (bottom - top)) * (colours.length - 1);
    const index = Math.floor(position);
    for (let x = 0; x < c.canvas.width; x++) {
      const useNext = (position - index) * 16 > DITHER[y % 4]![x % 4]!;
      c.fillStyle = colours[useNext ? index + 1 : index]!;
      c.fillRect(x, y, 1, 1);
    }
  }
}

/** One column per pixel. Two sine waves added together look less regular than one. */
function hills(c: Canvas, base: number, height: number, stretch: number, colour: string) {
  c.fillStyle = colour;
  for (let x = 0; x < c.canvas.width; x++) {
    const rise = Math.sin(x / stretch) * 0.7 + Math.sin(x / (stretch * 0.37) + 2) * 0.3;
    c.fillRect(x, Math.round(base - height * (0.6 + 0.4 * rise)), 1, c.canvas.height);
  }
}

function cloud(c: Canvas, x: number, y: number, width: number) {
  c.fillStyle = '#ffffff';
  c.fillRect(x + 2, y, Math.round(width * 0.5), 2);
  c.fillRect(x, y + 2, width, 3);
  c.fillStyle = '#d9ccff';
  c.fillRect(x, y + 5, width, 1);
}

function sprite(c: Canvas, name: SpriteName, x: number, y: number) {
  SPRITES[name].forEach((row, dy) => [...row].forEach((letter, dx) => {
    if (letter === '.') return;
    c.fillStyle = COLOURS[letter]!;
    c.fillRect(x + dx, y + dy, 1, 1);
  }));
}

/** Everything that never moves. Painted once, then copied under each frame. */
export function paintBackground(c: Canvas) {
  const { width, height } = c.canvas;
  const road = height - 14;
  ditheredBands(c, 0, road, ['#12a5f5', '#46c3fb', '#9fe3fd', '#e2f7ff']);
  hills(c, road - 14, height * 0.16, 11, '#c9b8fa');
  hills(c, road - 5, height * 0.09, 6, '#25b85a');
  ditheredBands(c, road - 6, road, ['#b9ec35', '#d3f65a']);
  c.fillStyle = '#3a3a44';
  c.fillRect(0, road, width, 14);
  c.fillStyle = '#ffd95a';
  for (let x = 2; x < width; x += 12) c.fillRect(x, road + 9, 6, 1); // lane markings
}

/** Everything that moves. Positions depend only on the time, so there is no state to keep. */
export function paintMoving(c: Canvas, seconds: number) {
  const { width, height } = c.canvas;
  /** Moves right at a speed and comes back in from the left. */
  const loop = (start: number, speed: number, size: number) => Math.round((start + seconds * speed) % (width + size)) - size;
  cloud(c, loop(width * 0.3, 1.2, 26), Math.round(height * 0.08), 22);
  cloud(c, loop(width * 0.9, 0.8, 26), Math.round(height * 0.2), 15);
  const bump = Math.floor(seconds * 5) % 2; // the scooter jiggles by one pixel
  sprite(c, 'scooter', loop(width * 0.75, 11, 15), height - 20 - bump);
}
