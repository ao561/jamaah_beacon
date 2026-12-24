import { useEffect, useState } from 'react';

const measure = () => ({
  height: window.innerHeight,
  /** Larger when someone has asked their browser for larger text. */
  rem: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
});

/** The screen's height and the size of a rem, in pixels. */
export function useViewport() {
  const [viewport, setViewport] = useState(measure);
  useEffect(() => {
    const update = () => setViewport(measure());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return viewport;
}
