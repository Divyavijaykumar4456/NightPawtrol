import { useEffect, useRef } from 'react';

interface Flake { x: number; y: number; r: number; speed: number; drift: number; vx: number; vy: number; life: number }

const MAX_FLAKES = 260;

// Snow behind the page. It moves out of the way of the pointer, and tapping the open sky throws a snowball.
export default function Snowfall() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return undefined;
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = performance.now();
    const pointer = { x: -999, y: -999 };
    const flakes: Flake[] = [];

    const newFlake = (y: number): Flake => ({
      x: Math.random() * width, y, r: 1 + Math.random() * 2.6, speed: 22 + Math.random() * 38,
      drift: Math.random() * Math.PI * 2, vx: 0, vy: 0, life: Infinity,
    });
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const draw = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const cold = document.documentElement.classList.contains('cold-night');
      const target = Math.round(Math.min(width / 11, 110) * (cold ? 1.9 : 1));
      const falling = flakes.filter((f) => f.life === Infinity).length;
      if (falling < target) flakes.push(newFlake(-5));
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#fff';
      for (let i = flakes.length - 1; i >= 0; i -= 1) {
        const f = flakes[i];
        const dx = f.x - pointer.x;
        const dy = f.y - pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 90 && dist > 0) {
          f.vx += (dx / dist) * 260 * dt;
          f.vy += (dy / dist) * 160 * dt;
        }
        f.vx *= 0.97;
        f.vy *= 0.97;
        f.drift += dt;
        f.x += (f.vx + Math.sin(f.drift) * 12 + (cold ? 26 : 0)) * dt;
        f.y += (f.vy + f.speed) * dt;
        f.life -= dt;
        if (f.life <= 0 || (f.y > height + 5 && (f.life !== Infinity || falling > target))) {
          flakes.splice(i, 1);
          continue;
        }
        if (f.y > height + 5) Object.assign(f, newFlake(-5));
        if (f.x > width + 5) f.x = -5;
        if (f.x < -5) f.x = width + 5;
        ctx.globalAlpha = f.life === Infinity ? 0.35 + f.r * 0.17 : Math.min(1, f.life);
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };
    const onMove = (e: PointerEvent) => { pointer.x = e.clientX; pointer.y = e.clientY; };
    const onLeave = () => { pointer.x = -999; pointer.y = -999; };
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.matches('html, body, .app, .page, .page > div')) return;
      for (let i = 0; i < 26 && flakes.length < MAX_FLAKES; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const force = 60 + Math.random() * 190;
        flakes.push({ ...newFlake(e.clientY), x: e.clientX, r: 1.5 + Math.random() * 3, vx: Math.cos(angle) * force, vy: Math.sin(angle) * force - 60, life: 1.6 });
      }
    };

    resize();
    for (let i = 0; i < Math.min(width / 11, 110); i += 1) flakes.push(newFlake(Math.random() * height));
    frame = requestAnimationFrame(draw);
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      document.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return <canvas ref={ref} className="snowfall" aria-hidden="true" />;
}
