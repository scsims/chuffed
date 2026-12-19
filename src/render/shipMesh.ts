import * as THREE from 'three/webgpu';
import { mulberry32, SHIP, shipIdentity, type Ship } from '../world';
import type { CitySmoke, Smoking } from './citySmoke';
import { Kit } from './kit';
import { haloSprite } from './lighting';
import { funnelTop, ship } from './shipModel';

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
