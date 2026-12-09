import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The simulation must stay independent of rendering, audio and the browser,
 * so it can run headless in tests (and later in a worker). This test fails
 * if anything under src/sim imports a package or reaches outside src/sim.
 */

const simRoot = join(import.meta.dirname, '..', 'src', 'sim');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('simulation purity', () => {
  it('src/sim imports only from itself', () => {
    const offenders: string[] = [];
    for (const file of files(simRoot)) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/(?:import|export)[^'"]*from\s*['"]([^'"]+)['"]/g)) {
        const spec = m[1]!;
        const resolved = spec.startsWith('.') ? relative(simRoot, join(file, '..', spec)) : spec;
        if (!spec.startsWith('.') || resolved.startsWith('..')) {
          offenders.push(`${relative(simRoot, file)} imports '${spec}'`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('src/world imports only from itself and the simulation', () => {
    const worldRoot = join(simRoot, '..', 'world');
    const offenders: string[] = [];
    for (const file of files(worldRoot)) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/(?:import|export)[^'"]*from\s*['"]([^'"]+)['"]/g)) {
        const spec = m[1]!;
        const resolved = spec.startsWith('.') ? relative(worldRoot, join(file, '..', spec)) : spec;
        const ok = spec.startsWith('.') && (!resolved.startsWith('..') || resolved.startsWith(join('..', 'sim')));
        if (!ok) offenders.push(`${relative(worldRoot, file)} imports '${spec}'`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
