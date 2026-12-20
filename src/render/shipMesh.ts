import * as THREE from 'three/webgpu';
import { DOCK, deckAt, keelAt, mulberry32, SHIP, shipIdentity, TUG, type Docks, type DockShip, type DockShipping, type Ship } from '../world';
import type { CitySmoke, Smoking } from './citySmoke';
import { freeze, moved } from './freeze';
import { Kit, M, paint, type V3 } from './kit';
import { haloSprite } from './lighting';
import { funnelTop, hull, ship } from './shipModel';

/**
 * The coasters that go through the swing bridge: two or three of them, by
 * turns, each the same build in her own line's colours. Under way they show
 * their lights: white at the masthead, green to starboard and red to port.
 */

const FLEET = 3;

export class ShipViews {
  readonly group = new THREE.Group();
  private readonly ships: THREE.Group[] = [];
  /** Her funnel's smoke, going along with her. */
  private readonly smoke: Smoking;

  constructor(
    seed: number,
    private readonly waterLevel: number,
    citySmoke: CitySmoke,
  ) {
    const f = funnelTop(SHIP);
    this.smoke = citySmoke.add({ x: 0, z: 0, y: waterLevel - SHIP.draught + f.y, radius: f.radius, plume: 'funnel' });
    this.smoke.smoking = false;
    this.group.name = 'ships under way';
    const used = new Set<string>();
    for (let i = 0; i < FLEET; i++) {
      const g = new THREE.Group();
      const kit = new Kit();
      const rng = mulberry32((seed ^ (0x5417 + i * 7919)) >>> 0);
      ship(kit, new THREE.Matrix4(), SHIP, shipIdentity(rng, SHIP.aft, used), rng);
      // The quay's lamps stay where they're put: hers go with her.
      kit.lamps.length = 0;
      kit.build(g);
      const light = (colour: number, x: number, y: number, z: number, size: number) => {
        const s = haloSprite(colour, size);
        s.position.set(x, y, z);
        g.add(s);
      };
      light(0xfff0d0, SHIP.length * 0.02, SHIP.depth + SHIP.mast + 0.3, 0, 2.2);
      light(0x40ff90, -SHIP.length * 0.25, SHIP.depth + 5.5, SHIP.beam * 0.3, 1.4);
      light(0xff4030, -SHIP.length * 0.25, SHIP.depth + 5.5, -SHIP.beam * 0.3, 1.4);
      g.visible = false;
      this.ships.push(g);
      this.group.add(g);
    }
  }

  update(ship: Ship | null, pose: { x: number; z: number; heading: number } | null): void {
    this.smoke.smoking = ship !== null && pose !== null;
    if (pose) {
      const { x } = funnelTop(SHIP);
      this.smoke.x = pose.x + Math.cos(pose.heading) * x;
      this.smoke.z = pose.z + Math.sin(pose.heading) * x;
    }
    this.ships.forEach((g, i) => {
      g.visible = ship !== null && ship.number % FLEET === i;
      if (!g.visible || !pose) return;
      g.position.set(pose.x, this.waterLevel - SHIP.draught, pose.z);
      g.rotation.y = -pose.heading;
    });
  }
}

/** Her lamps where the ship goes about: theirs go with her. */
function lights(g: THREE.Group, kit: Kit): void {
  for (const l of kit.lamps) {
    const s = haloSprite(l.colour ?? 0xffe2b0, l.halo ?? 1.4);
    s.position.set(l.x, l.y, l.z);
    g.add(s);
  }
  kit.lamps.length = 0;
}

/**
 * The docks' own ships, at their berths with their ropes out, or on the
 * move; and the tug, with her line.
 */
export class DockShipViews {
  readonly group = new THREE.Group();
  private readonly ships: Array<{ ship: DockShip; body: THREE.Group; ropes: THREE.Group; smoke: Smoking[]; at: { x: number; z: number; heading: number }; state: DockShip['state'] | null }>;
  private readonly tug = new THREE.Group();
  private readonly tugSmoke: Smoking;
  private readonly line: THREE.Mesh;

  constructor(
    private readonly docks: Docks,
    private readonly shipping: DockShipping,
    seed: number,
    private readonly citySmoke: CitySmoke,
  ) {
    const { group } = this;
    group.name = 'dock ships';
    this.ships = shipping.fleet.map((s, i) => {
      const body = new THREE.Group();
      const kit = new Kit();
      ship(kit, new THREE.Matrix4(), s.spec, s, mulberry32((seed ^ (0x2d0c5 + i * 7919)) >>> 0));
      lights(body, kit);
      kit.build(body);
      const ropes = new THREE.Group();
      ropes.position.set(docks.origin.x, 0, docks.origin.z);
      ropes.rotation.y = -docks.origin.heading;
      body.visible = false;
      group.add(body, ropes);
      freeze(body);
      freeze(ropes);
      // Her funnel, and the waste pipe beside it, blowing a little.
      const f = funnelTop(s.spec);
      const smoke = [
        citySmoke.add({ x: 0, z: 0, y: keelAt(s.spec) + f.y, radius: f.radius, plume: 'funnel' }),
        citySmoke.add({ x: 0, z: 0, y: keelAt(s.spec) + f.y - 0.3, radius: 0.08, plume: 'wisp' }),
      ];
      return { ship: s, body, ropes, smoke, at: { x: NaN, z: 0, heading: 0 }, state: null };
    });
    const kit = new Kit();
    tugBoat(kit);
    lights(this.tug, kit);
    kit.build(this.tug);
    group.add(this.tug);
    this.tugSmoke = citySmoke.add({ x: 0, z: 0, y: DOCK.waterLevel - TUG.draught + TUG_FUNNEL.y, radius: TUG_FUNNEL.radius, plume: 'funnel' });
    this.line = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5), ROPE);
    group.add(this.line);
  }

  update(camera: THREE.Vector3, far: number): void {
    const seen = (x: number, z: number, r: number) => Math.hypot(x - camera.x, z - camera.z) - r < far;
    for (const v of this.ships) {
      const { ship: s, body, ropes, at } = v;
      const { x, z, heading } = s.pose;
      if (x !== at.x || z !== at.z || heading !== at.heading) {
        Object.assign(at, s.pose);
        body.position.set(x, keelAt(s.spec), z);
        body.rotation.y = -heading;
        body.updateMatrix();
        body.matrixWorld.copy(body.matrix);
        for (const c of body.children) moved(c);
        const f = funnelTop(s.spec);
        v.smoke.forEach((smoke, i) => {
          const along = f.x + (i ? f.radius + 0.25 : 0);
          smoke.x = x + Math.cos(heading) * along;
          smoke.z = z + Math.sin(heading) * along;
        });
      }
      if (s.state !== v.state) {
        v.state = s.state;
        // Her ropes, out to the bollards when she's made fast and in when she's not.
        for (const o of ropes.children) (o as THREE.Mesh).geometry.dispose();
        ropes.clear();
        if (s.state === 'moored') {
          const kit = new Kit();
          moorings(kit, this.docks, s);
          kit.build(ropes);
          ropes.children.forEach(moved);
        }
      }
      const afloat = s.state !== 'away';
      for (const smoke of v.smoke) smoke.smoking = afloat && s.steaming;
      body.visible = ropes.visible = afloat && seen(x, z, s.spec.length / 2);
    }
    const { tug } = this.shipping;
    const { origin } = this.docks;
    const c = Math.cos(origin.heading);
    const n = Math.sin(origin.heading);
    const place = (p: { x: number; z: number }) => ({ x: origin.x + p.x * c - p.z * n, z: origin.z + p.x * n + p.z * c });
    const p = place(tug);
    const heading = origin.heading + tug.heading;
    this.tug.visible = seen(p.x, p.z, TUG.length);
    this.tug.position.set(p.x, DOCK.waterLevel - TUG.draught, p.z);
    this.tug.rotation.y = -heading;
    this.tugSmoke.x = p.x + Math.cos(heading) * TUG_FUNNEL.x;
    this.tugSmoke.z = p.z + Math.sin(heading) * TUG_FUNNEL.x;
    this.line.visible = this.tug.visible && tug.line !== null;
    if (tug.line) {
      const end = place(tug.line);
      const m = this.shipping.movement!.ship.spec;
      this.line.position.set(p.x + Math.cos(heading) * TUG_HOOK.x, DOCK.waterLevel - TUG.draught + TUG_HOOK.y, p.z + Math.sin(heading) * TUG_HOOK.x);
      const to = new THREE.Vector3(end.x, keelAt(m) + deckAt(m, 0.95) + 1.5, end.z);
      this.line.scale.set(1, 1, to.distanceTo(this.line.position));
      this.line.lookAt(to);
    }
  }
}

const ROPE = paint(0x857453, 0.95);

/** A ship's ropes: head and stern lines and springs, out to the quay's bollards and sagging, in the docks' frame. */
function moorings(kit: Kit, docks: Docks, s: DockShip): void {
  const north = s.quay === 'north';
  const edge = north ? docks.basin.z0 - 0.7 : docks.basin.z1 + 0.7;
  const side = north ? -1 : 1;
  const bow = s.west ? -1 : 1;
  // (The bollards stand every 14 m along.)
  const bollard = (x: number) => docks.basin.x0 + 6 + Math.round((x - docks.basin.x0 - 6) / 14) * 14;
  for (const [u, along] of [[0.93, 12], [0.9, -14], [0.07, -12], [0.1, 14]] as const) {
    const x = s.x + bow * (u - 0.5) * s.spec.length;
    const y = keelAt(s.spec) + deckAt(s.spec, u) + (s.spec.aft ? 1.5 : 2.1);
    const from: V3 = [x, y, s.z + side * s.spec.beam * (u > 0.5 ? 0.2 : 0.3)];
    const to: V3 = [Math.max(docks.basin.x0 + 6, bollard(x + bow * along)), 0.45, edge];
    let last = from;
    for (let k = 1; k <= 8; k++) {
      const t = k / 8;
      const p: V3 = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t - 2.4 * t * (1 - t), from[2] + (to[2] - from[2]) * t];
      kit.bar(ROPE, last, p, 0.07);
      last = p;
    }
  }
}

/** Where the tug's funnel and her towing hook are, along her from amidships and up from her keel, m. */
const TUG_FUNNEL = { x: 0.6, y: 10.4, radius: 0.62 };
const TUG_HOOK = { x: -2.6, y: 5 };
const TUG_RED = paint(0x8e2a1c, 0.6);
const TUG_BUFF = paint(0xb98f55, 0.65);

/** A steam tug: low aft, for the line to sweep over; her wheelhouse well forward, and behind it a tall funnel over the engines. */
function tugBoat(kit: Kit): void {
  const { length: L, beam: B } = TUG;
  const m = new THREE.Matrix4();
  const D = hull(kit, m, { ...TUG, aft: true }, 2, { forecastle: { from: 0.8, height: 0.7 }, poop: { to: -1, height: 0 } });
  const deck = D(0.5);
  // A heavy rope fender round her stem, and a rubbing strake along each side.
  for (const side of [-1, 1]) kit.box(M.black, [-0.5, deck - 0.35, side * (B / 2 + 0.04)], [L * 0.62, 0.28, 0.2]);
  kit.post(M.black, [L / 2 - 0.35, deck - 0.2, 0], 0.45, 1.5, 12);
  // Bulwarks along the waist, and the casing over the boiler and engines.
  for (const side of [-1, 1]) kit.box(M.black, [0, deck + 0.35, side * (B / 2 - 0.12)], [L * 0.55, 0.7, 0.1]);
  kit.box(TUG_BUFF, [1.4, deck + 1.05, 0], [8.4, 2.1, 3.2]);
  kit.box(M.black, [1.4, deck + 2.14, 0], [8.7, 0.1, 3.5]);
  for (const side of [-1, 1]) for (let x = -1.6; x <= 4.8; x += 1.6) kit.add(M.glass, new THREE.CylinderGeometry(0.2, 0.2, 0.06, 14).rotateX(Math.PI / 2).translate(x, deck + 1.3, side * 1.6));
  // The wheelhouse, its windows all round, with the bell before it.
  kit.box(M.mast, [4.1, deck + 3.2, 0], [2.3, 2, 2.4]);
  kit.box(M.glass, [4.1, deck + 3.65, 0], [2.36, 0.75, 2.46]);
  kit.box(M.black, [4.1, deck + 4.28, 0], [2.8, 0.14, 2.9]);
  // The funnel: buff bands and a black top.
  const F = TUG_FUNNEL;
  const foot = deck + 2.1;
  kit.post(TUG_RED, [F.x, foot, 0], F.radius, F.y - foot - 1.1, 20);
  kit.post(M.black, [F.x, F.y - 1.1, 0], F.radius + 0.02, 1.1, 20);
  for (const side of [-1, 1]) {
    kit.post(M.hullRed, [-1.1, deck + 2.1, side * 1], 0.16, 1.1, 10);
    kit.add(M.hullRed, new THREE.SphereGeometry(0.34, 10, 8).translate(-0.95, deck + 3.2, side * 1));
  }
  // The mast, hinged to lower under bridges; the towing hook, and the bows over the after deck that the line slides on.
  kit.post(M.mast, [2.2, deck + 2.1, 0], 0.11, 7.6, 8, undefined, 0.06);
  kit.box(M.iron, [TUG_HOOK.x, TUG_HOOK.y, 0], [0.7, 0.3, 0.3]);
  kit.post(M.iron, [TUG_HOOK.x + 0.3, deck, 0], 0.16, TUG_HOOK.y - deck, 8);
  for (const x of [-5, -8]) {
    const y = D(0.5 + x / L) + 1.5;
    kit.bar(M.iron, [x, y, -B * 0.36], [x, y, B * 0.36], 0.12);
    for (const side of [-1, 1]) kit.bar(M.iron, [x, y, side * B * 0.36], [x, y - 1.5, side * B * 0.42], 0.12);
  }
  // Her lamps: two at the masthead, that she's towing, and her sides.
  const lamp = (x: number, y: number, z: number, colour: number, halo: number) => kit.lamps.push({ x, y, z, ground: 0, colour: new THREE.Color(colour), halo, pool: 0 });
  lamp(2.2, deck + 9.5, 0, 0xfff0d0, 1.6);
  lamp(2.2, deck + 8.4, 0, 0xfff0d0, 1.6);
  lamp(4.1, deck + 4, 1.5, 0x40ff90, 1);
  lamp(4.1, deck + 4, -1.5, 0xff4030, 1);
}
