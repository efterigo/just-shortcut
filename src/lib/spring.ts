import { useEffect, useReducer, useRef } from 'react';

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass?: number;
  precision?: number;
}

/** Underdamped (ζ≈0.58) — bouncy, organic hover response. */
export const HOVER_SPRING: SpringConfig = { stiffness: 420, damping: 24 };
/** Slightly calmer bloom for the menu opening. */
export const OPEN_SPRING: SpringConfig = { stiffness: 300, damping: 22 };

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Animates an array of numbers towards `targets` with a semi-implicit spring integrator.
 * The same values drive both the WebGL shader uniforms and the SVG transforms, so glass
 * refraction and icons stay perfectly in sync. Renders only while the spring is moving.
 *
 * When `resetKey` changes, values jump synchronously (during render) to `resetFrom`.
 */
export function useSpringValues(
  targets: readonly number[],
  config: SpringConfig,
  resetKey?: string | number,
  resetFrom?: readonly number[]
): number[] {
  const valuesRef = useRef<number[]>(resetFrom ? [...resetFrom] : [...targets]);
  const velocitiesRef = useRef<number[]>(targets.map(() => 0));
  const targetsRef = useRef<readonly number[]>(targets);
  const configRef = useRef<SpringConfig>(config);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const lastResetRef = useRef<string | number | undefined>(resetKey);
  const [, forceRender] = useReducer((x: number) => x + 1, 0);

  targetsRef.current = targets;
  configRef.current = config;

  if (resetKey !== lastResetRef.current) {
    lastResetRef.current = resetKey;
    if (resetFrom) {
      valuesRef.current = [...resetFrom];
      velocitiesRef.current = resetFrom.map(() => 0);
    }
  }

  const targetsKey = targets.join('|');

  useEffect(() => {
    if (prefersReducedMotion()) {
      valuesRef.current = [...targetsRef.current];
      velocitiesRef.current = targetsRef.current.map(() => 0);
      forceRender();
      return;
    }

    const step = (ts: number) => {
      const last = lastTsRef.current ?? ts - 1000 / 60;
      const dt = Math.min(0.034, Math.max(0.001, (ts - last) / 1000));
      lastTsRef.current = ts;

      const { stiffness, damping, mass = 1, precision = 0.0015 } = configRef.current;
      const tg = targetsRef.current;
      const v = valuesRef.current;
      const vel = velocitiesRef.current;
      const substeps = 4;
      const h = dt / substeps;
      let settled = true;

      for (let i = 0; i < tg.length; i++) {
        for (let s = 0; s < substeps; s++) {
          const force = -stiffness * (v[i] - tg[i]) - damping * vel[i];
          vel[i] += (force / mass) * h;
          v[i] += vel[i] * h;
        }
        if (Math.abs(v[i] - tg[i]) > precision || Math.abs(vel[i]) > precision * 10) {
          settled = false;
        } else {
          v[i] = tg[i];
          vel[i] = 0;
        }
      }

      forceRender();

      if (settled) {
        rafRef.current = null;
        lastTsRef.current = null;
      } else {
        rafRef.current = requestAnimationFrame(step);
      }
    };

    if (rafRef.current === null) {
      lastTsRef.current = null;
      rafRef.current = requestAnimationFrame(step);
    }
  }, [targetsKey, resetKey]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      rafRef.current = null;
    },
    []
  );

  return valuesRef.current.slice();
}
