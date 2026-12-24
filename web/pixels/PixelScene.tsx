import { useEffect, useRef } from 'react';
import { paintBackground, paintMoving } from './scene.js';

const PIXEL = 5; // screen pixels per art pixel
const FRAME_MS = 80; // about 12 frames a second suits pixel art and costs little

/** A canvas that fills its parent. It stops while off screen, and holds still if the user prefers less motion. */
export function PixelScene() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const context = canvas.getContext('2d')!;
    const background = document.createElement('canvas');
    const stillOnly = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let timer: number | undefined;

    function draw() {
      context.drawImage(background, 0, 0);
      paintMoving(context, performance.now() / 1000);
    }

    // Repaint the background whenever the size changes. This also runs once at the start.
    const resize = new ResizeObserver(() => {
      canvas.width = background.width = Math.max(1, Math.ceil(canvas.clientWidth / PIXEL));
      canvas.height = background.height = Math.max(1, Math.ceil(canvas.clientHeight / PIXEL));
      paintBackground(background.getContext('2d')!);
      draw();
    });
    const visibility = new IntersectionObserver(([entry]) => {
      window.clearInterval(timer);
      if (entry!.isIntersecting && !stillOnly) timer = window.setInterval(draw, FRAME_MS);
    });
    resize.observe(canvas);
    visibility.observe(canvas);

    return () => {
      window.clearInterval(timer);
      resize.disconnect();
      visibility.disconnect();
    };
  }, []);

  return <canvas ref={ref} className="pixel-scene" aria-hidden="true" />;
}
