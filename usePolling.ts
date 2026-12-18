import { useEffect } from 'react';

// Runs `load` now, then again `intervalMs` after each run finishes, so runs never overlap.
// Hidden tabs stop refreshing and catch up when they are shown again.
export function usePolling(load: () => Promise<void>, intervalMs: number): void {
  useEffect(() => {
    let alive = true;
    let running = false;
    let timer: number | undefined;
    const run = async () => {
      window.clearTimeout(timer);
      if (!alive || running) return;
      running = true;
      try {
        await load();
      } finally {
        running = false;
        if (alive && !document.hidden) timer = window.setTimeout(run, intervalMs);
      }
    };
    const onVisibility = () => {
      if (document.hidden) window.clearTimeout(timer);
      else void run();
    };
    void run();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [load, intervalMs]);
}
