import { useMemo } from 'react';
import { StockSimGame } from './embed/StockSimGame';
import type { GameMode } from './engine/types';

function readUrlConfig(): {
  mode: GameMode;
  seed: string;
  embedded: boolean;
  allowedParentOrigins: string[];
} {
  if (typeof window === 'undefined') {
    return { mode: 'infinite', seed: 'INF-2026', embedded: false, allowedParentOrigins: [] };
  }
  const params = new URLSearchParams(window.location.search);
  const mode: GameMode = params.get('mode') === 'historical' ? 'historical' : 'infinite';
  const seed = params.get('seed')?.trim() || 'INF-2026';
  const embedded = params.get('embed') === '1';
  const allowedParentOrigins = (params.get('parentOrigin') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return { mode, seed, embedded, allowedParentOrigins };
}

export function App() {
  const cfg = useMemo(() => readUrlConfig(), []);
  return (
    <StockSimGame
      initialMode={cfg.mode}
      initialSeed={cfg.seed}
      embedded={cfg.embedded}
      allowedParentOrigins={cfg.allowedParentOrigins}
    />
  );
}
