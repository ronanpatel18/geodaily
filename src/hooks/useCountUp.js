import { useEffect, useState } from 'react';

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Animates a number from 0 up to `target` (ease-out) and returns the current value.
 * Non-numeric targets are returned unchanged; reduced-motion users get the final value immediately.
 */
export function useCountUp(target, { duration = 900, delay = 0 } = {}) {
  const numeric = typeof target === 'number' && Number.isFinite(target);
  const [value, setValue] = useState(numeric && !reducedMotion() ? 0 : target);

  useEffect(() => {
    if (!numeric || reducedMotion() || target === 0) { setValue(target); return undefined; }
    let raf = 0;
    let start = 0;
    const tick = (now) => {
      if (!start) start = now + delay;
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = 1 - (1 - t) ** 3;
      setValue(Math.round(target * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, numeric, duration, delay]);

  return value;
}
