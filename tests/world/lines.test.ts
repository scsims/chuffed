import { describe, expect, it } from 'vitest';
import { aboutNetwork, dayTimetable, generateNetwork, lineAt, linesOf, playerDuties, turnOnMap, wayBetween } from '../../src/world';

const SEEDS = [1930, 4, 7, 42, 54];

describe('the lines of the railway', () => {
  it.each(SEEDS)('join where their junctions are, each named at both (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const lines = linesOf(n);
    expect(lines).toHaveLength(1 + n.branches.length + (n.crossCountry ? 1 : 0) + n.minerals.length);
    expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
    // Every junction there is, once on each of its lines.
    const names = [...n.junctions.map((j) => j.name), ...n.minerals.map((m) => m.junction)].sort();
    expect(lines.flatMap((l) => l.connections.map((k) => k.junction)).sort()).toEqual([...names, ...names].sort());
    for (const l of lines) {
      for (const k of l.connections) {
        const other = lines.find((o) => o.id === k.to)!;
        expect(other.connections).toContainEqual({ c: k.there, there: k.c, to: l.id, junction: k.junction });
        // No further apart than the junction's own curves.
        const [p, q] = [l.frame.at(k.c), other.frame.at(k.there)];
        expect(Math.hypot(p.x - q.x, p.z - q.z), k.junction).toBeLessThan(450);
      }
    }
  });

  it.each(SEEDS)('are told apart: every station, yard and works is on its own (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const lines = linesOf(n);
    const on = (p: { x: number; z: number }) => lineAt(lines, p.x, p.z)?.line.id;
    for (const l of lines) for (const s of l.stations) expect(on(l.frame.at((s.from + s.to) / 2)), s.name).toBe(l.id);
    for (const y of n.yards) expect(on(y.layout.frame), y.name).toBe('main');
    for (const b of n.branches) expect(on(b.yard.layout.frame), b.yard.name).toBe(`branch:${b.name}`);
    for (const m of n.minerals) expect(on(m.works), m.name).toBe(`mineral:${m.name}`);
    expect(on(n.docks.origin)).toBe('main');
    // Where two part, it's still on the one it came along.
    const branch = lines.find((l) => l.kind === 'branch')!;
    const p = branch.frame.at(0);
    expect(lineAt(lines, p.x, p.z, branch.id)!.line).toBe(branch);
  });

  it('are gone between by their junctions', () => {
    const n = generateNetwork(1930);
    const lines = linesOf(n);
    const works = lines.find((l) => l.kind === 'mineral')!;
    const branch = lines.find((l) => l.kind === 'branch')!;
    const way = wayBetween(lines, { line: works, c: 900 }, { line: branch, c: 5000 });
    expect(way.map((s) => s.line.id)).toEqual([works.id, 'main', branch.id]);
    expect([way[0]!.from, way[0]!.to, way[2]!.from, way[2]!.to]).toEqual([900, 0, 0, 5000]);
    expect(way[1]!.from).toBe(n.minerals.find((m) => works.id === `mineral:${m.name}`)!.chainage);
  });

  it.each([1930, 4])('show every turn on the map, the whole way it goes (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const lines = linesOf(n);
    for (const d of playerDuties(n, dayTimetable(n))) {
      const t = turnOnMap(n, lines, d);
      if (!d.train) {
        expect(t.spans).toEqual([]);
        continue;
      }
      // On from where the last part ended, or over to another line where they join.
      for (let i = 1; i < t.spans.length; i++) {
        const [a, b] = [t.spans[i - 1]!, t.spans[i]!];
        if (a.line === b.line) expect(b.from, d.title).toBe(a.to);
        else expect(a.line.connections.some((k) => k.to === b.line.id && k.c === a.to && k.there === b.from), d.title).toBe(true);
      }
      const kinds = new Set(t.spans.map((s) => s.line.kind));
      expect(kinds.has('mineral'), d.title).toBe(d.train.kind === 'mineral');
      expect(kinds.has('crossCountry'), d.title).toBe(/^(DX|RX)/.test(d.id));
      // (An Up goods only stops at the depot.)
      expect(t.stops.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('are described: a fishing harbour and its trains only where there is one', () => {
    expect(aboutNetwork(generateNetwork(4)).join()).toContain('fishing harbour');
    expect(aboutNetwork(generateNetwork(1930)).join()).not.toContain('fishing harbour');
  });
});
