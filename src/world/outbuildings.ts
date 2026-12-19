import type { Building, Material, Roof, Vent } from './city';
import type { Pose } from '../sim';
import { range, type Rng } from './random';
import type { WorksKind, WorksSite } from './works';

/**
 * The small buildings that gather about any works: the men's mess rooms and
 * wash-houses, the time office by the gate, the fitters' and joiners' shops,
 * the smithy, stores, an ambulance room, a canteen, a bicycle shed and the
 * latrines. They went up one at a time wherever there was room, in the
 * company's brick.
 */
type Outbuilding = 'workshop' | 'smithy' | 'mess' | 'washhouse' | 'timeOffice' | 'stores' | 'ambulance' | 'canteen' | 'bicycles' | 'latrines' | 'oilStore';

interface Plan {
  kind: Building['kind'];
  length: [number, number];
  depth: [number, number];
  height: [number, number];
  roof: Roof;
  material: Material;
  /** A chimney at the back, so much above the ridge, with a fire under it. */
  stack?: number;
}

const PLANS: Record<Outbuilding, Plan> = {
  workshop: { kind: 'works', length: [18, 26], depth: [9, 11], height: [5, 6], roof: 'pitched', material: 'sootyBrick' },
  smithy: { kind: 'works', length: [10, 14], depth: [7, 8.5], height: [4.2, 4.8], roof: 'monitor', material: 'sootyBrick', stack: 3 },
  mess: { kind: 'office', length: [12, 16], depth: [6, 7], height: [3.2, 3.6], roof: 'pitched', material: 'redBrick', stack: 0.9 },
  washhouse: { kind: 'office', length: [15, 20], depth: [8, 10], height: [4, 4.4], roof: 'flat', material: 'redBrick', stack: 1.4 },
  timeOffice: { kind: 'office', length: [6, 8], depth: [4.5, 5.5], height: [3, 3.4], roof: 'hipped', material: 'redBrick', stack: 0.8 },
  stores: { kind: 'store', length: [14, 20], depth: [8, 10], height: [4.4, 5.2], roof: 'pitched', material: 'sootyBrick' },
  ambulance: { kind: 'office', length: [9, 11], depth: [6, 7], height: [3.3, 3.6], roof: 'hipped', material: 'redBrick', stack: 0.8 },
  canteen: { kind: 'office', length: [20, 26], depth: [9, 11], height: [3.8, 4.4], roof: 'pitched', material: 'redBrick', stack: 1 },
  bicycles: { kind: 'shed', length: [12, 18], depth: [2.4, 2.8], height: [2.2, 2.4], roof: 'pitched', material: 'sootyBrick' },
  latrines: { kind: 'shed', length: [6, 9], depth: [2.6, 3.2], height: [2.4, 2.6], roof: 'pitched', material: 'redBrick' },
  oilStore: { kind: 'shed', length: [5, 7], depth: [4, 5], height: [2.8, 3.2], roof: 'pitched', material: 'sootyBrick' },
};

/** What each kind of works has of them, the most wanted first; and more where it's large. */
const WANTED: Record<WorksKind, Outbuilding[]> = {
  colliery: ['workshop', 'mess', 'timeOffice', 'stores', 'smithy', 'latrines', 'bicycles'],
  powerStation: ['workshop', 'mess', 'timeOffice', 'washhouse', 'stores', 'bicycles', 'latrines', 'oilStore'],
  brickworks: ['mess', 'timeOffice', 'workshop', 'latrines', 'bicycles'],
  quarry: ['mess', 'smithy', 'timeOffice', 'latrines', 'stores'],
  steelworks: ['timeOffice', 'workshop', 'canteen', 'washhouse', 'mess', 'stores', 'ambulance', 'smithy', 'latrines', 'bicycles', 'oilStore', 'latrines'],
};
const LARGE: Outbuilding[] = ['mess', 'latrines', 'oilStore', 'stores'];

export interface OutbuildingSite {
  kind: WorksKind;
  /** From the works's frame into the world, and back. */
  at(x: number, z: number): Pose;
  /** All its track, close set, in its frame. */
  rails: Array<{ x: number; z: number }>;
  /** Where its frame's levelled ground is: everything's put on it. */
  level: (x: number, z: number) => boolean;
  /** Its sidings, along it; and how far on its own lines go, if it has any; the engines' sheds, which have a fitting shop by them. */
  sidings: [number, number];
  length: number;
  sheds: Array<{ x: number; z: number; half: number; side: 1 | -1 }>;
}

/** Their chimneys, square, m; and how steep their roofs are, as the city draws them. */
const STACK = 0.9;
const ROOF_PITCH = 0.7;
/** Clear of any track, and of anything else standing, m. */
const OFF_TRACK = 4.2;
const APART = 2.6;
/** How near something else they're put, m: they gather about the works, not out on their own. */
const COMPANY = 14;

/** Put them down about a works, clear of what's `standing` there. */
export function planOutbuildings(s: OutbuildingSite, standing: WorksSite, rng: Rng): { buildings: Building[]; vents: Vent[] } {
  const out: Building[] = [];
  const vents: Vent[] = [];
  const o = s.at(0, 0);
  const [c, sn] = [Math.cos(o.heading), Math.sin(o.heading)];
  const local = (p: { x: number; z: number }) => ({ x: (p.x - o.x) * c + (p.z - o.z) * sn, z: -(p.x - o.x) * sn + (p.z - o.z) * c });
  /** Everything there, as boxes square to the frame: the middle, and half its length and breadth. */
  const boxes: Array<{ x: number; z: number; hx: number; hz: number }> = [];
  const box = (p: { x: number; z: number }, angle: number, length: number, depth: number) => {
    const [ca, sa] = [Math.abs(Math.cos(angle - o.heading)), Math.abs(Math.sin(angle - o.heading))];
    boxes.push({ ...local(p), hx: (length * ca + depth * sa) / 2, hz: (length * sa + depth * ca) / 2 });
  };
  for (const b of standing.buildings) box(b, b.angle, b.length, b.depth);
  for (const q of standing.structures) {
    if (q.kind === 'conveyor') {
      // From its foot, along its way.
      box({ x: q.x + (Math.cos(q.angle) * q.radius) / 2, z: q.z + (Math.sin(q.angle) * q.radius) / 2 }, q.angle, q.radius, 5);
    } else if (q.kind === 'headframe') box(q, q.angle, q.radius * 2 + 24, q.radius * 2 + 4);
    else box(q, q.angle, q.length ?? q.radius * 2.2, q.radius * 2.2);
  }
  for (const q of standing.chimneys) box(q, o.heading, q.baseRadius * 2, q.baseRadius * 2);
  for (const l of standing.powerLines) for (const p of l.pylons) box(p, o.heading, 9, 9);
  const paint = standing.buildings[0]?.paint;
  const material = (m: Material): Material => (s.kind === 'quarry' ? 'stone' : m);

  /** How far apart two boxes are, m. */
  const gap = (x: number, z: number, hx: number, hz: number, b: (typeof boxes)[number]) => Math.max(Math.abs(b.x - x) - b.hx - hx, Math.abs(b.z - z) - b.hz - hz);
  const fits = (x: number, z: number, hx: number, hz: number) => {
    let near = Infinity;
    for (const b of boxes) {
      const d = gap(x, z, hx, hz, b);
      if (d < APART) return false;
      near = Math.min(near, d);
    }
    if (near > COMPANY) return false;
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) if (!s.level(x + i * hx, z + j * hz)) return false;
    return !s.rails.some((r) => Math.abs(r.x - x) < hx + OFF_TRACK && Math.abs(r.z - z) < hz + OFF_TRACK);
  };
  const put = (what: Outbuilding, tries: () => { x: number; z: number; turned: boolean }, count = 400): boolean => {
    const plan = PLANS[what];
    const [length, depth, height] = [range(rng, ...plan.length), range(rng, ...plan.depth), range(rng, ...plan.height)];
    for (let k = 0; k < count; k++) {
      const { x, z, turned } = tries();
      const [hx, hz] = turned ? [depth / 2, length / 2] : [length / 2, depth / 2];
      if (!fits(x, z, hx, hz)) continue;
      const p = s.at(x, z);
      const angle = o.heading + (turned ? Math.PI / 2 : 0);
      const offset = length * range(rng, -0.3, 0.3);
      out.push({ kind: plan.kind, x: p.x, z: p.z, length, depth, angle, height, storeys: 1, roof: plan.roof, material: material(plan.material), tint: rng(), ...(paint === undefined ? {} : { paint }), ...(plan.stack ? { stack: { offset, height: plan.stack, size: STACK } } : {}) });
      if (plan.stack) {
        // (The stack stands on the back wall.)
        const back = -(depth + STACK) / 2;
        vents.push({ x: p.x + Math.cos(angle) * offset - Math.sin(angle) * back, z: p.z + Math.sin(angle) * offset + Math.cos(angle) * back, y: height + Math.min((depth / 2) * ROOF_PITCH, 6) + plan.stack, radius: 0.2, plume: 'stove' });
      }
      boxes.push({ x, z, hx, hz });
      return true;
    }
    return false;
  };

  const far = s.length;
  const anywhere = () => ({ x: range(rng, s.sidings[0] - 80, far), z: range(rng, -120, 90), turned: rng() < 0.3 });
  // The fitting shop by the engines' shed, then the men's and the rest about the works; the time office by the way in.
  for (const q of s.sheds) put('workshop', () => ({ x: q.x + range(rng, -14, 6), z: q.z + q.side * range(rng, q.half + APART + 4.5, q.half + 13), turned: false }));
  for (const what of [...WANTED[s.kind], ...(s.sheds.length ? LARGE : [])]) {
    if (what === 'timeOffice') put(what, () => ({ x: range(rng, s.sidings[0] - 80, s.sidings[0] + 20), z: range(rng, -50, 45), turned: false })) || put(what, anywhere);
    else if (what === 'workshop' && s.sheds.length) continue;
    else put(what, anywhere);
  }
  return { buildings: out, vents };
}
