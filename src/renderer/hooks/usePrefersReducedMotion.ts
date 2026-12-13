import * as React from 'react';

/**
 * Whether the person asked for less motion, which ci answers with the end
 * state at once rather than a movement.
 *
 * Read live, through the same media query a CSS rule would read, so a part
 * that is moving right now stops moving as soon as the preference changes.
 * Only a part whose motion is written in JavaScript needs this, because a
 * stylesheet answers the query itself.
 */
export function usePrefersReducedMotion(): boolean {
  const [prefersReducedMotion, setPrefersReducedMotion] =
    React.useState<boolean>(false);

  React.useEffect(() => {
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (): void => {
      setPrefersReducedMotion(mql.matches);
    };
    mql.addEventListener('change', onChange);
    setPrefersReducedMotion(mql.matches);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return prefersReducedMotion;
}
