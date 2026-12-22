import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { Gulls } from '../../src/render/gulls';
import { generateNetwork } from '../../src/world';

it('the gulls keep out over the sea, off the line and the cliffs', () => {
  const { shore, terrain, length } = generateNetwork(1930, 'coast');
  const gulls = new Gulls(shore!);
  const bodies = gulls.group.children[0] as THREE.InstancedMesh;
  const m = new THREE.Matrix4();
  let seen = 0;
  for (let c = 0; c < length; c += 90) {
    const p = terrain.at(c);
    gulls.update(3.7, new THREE.Vector3(p.x, 3, p.z), 1);
    if (!gulls.group.visible) continue;
    for (let i = 0; i < bodies.count; i++) {
      bodies.getMatrixAt(i, m);
      const [x, z] = [m.elements[12]!, m.elements[14]!];
      seen++;
      if (z < shore!.brink(x) + 3) expect.fail(`a gull ${(shore!.brink(x) - z).toFixed(0)} m inland at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
  }
  expect(seen).toBeGreaterThan(1000);
});
