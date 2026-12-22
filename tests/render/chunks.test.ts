import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Chunked, plainer } from '../../src/render/chunks';
import { QUALITY } from '../../src/render/quality';

const SIZE = 100;
const RANGE = 600;

/** One bush, in the middle of its chunk, in three shapes. */
function bush() {
  const shape = new THREE.BoxGeometry();
  return new Chunked('bushes', [{ x: 50, z: 50 }], (list) => {
    const full = new THREE.InstancedMesh(shape, new THREE.MeshBasicMaterial(), list.length);
    return [full, plainer(full, shape, 1), plainer(full, shape, 2), new THREE.Object3D()];
  }, SIZE, RANGE);
}

describe('things in chunks', () => {
  it('are drawn in one shape at a time, plainer the further off', () => {
    const chunked = bush();
    const chunk = chunked.group.children[0]!;
    const seen: number[] = [];
    for (let d = 0; d < 500; d += 5) {
      chunked.update(new THREE.Vector3(50 + d, 2, 50), 1000);
      const shown = chunk.children.map((o, i) => (o.visible ? i : -1)).filter((i) => i >= 0);
      // What has only the one shape is always drawn.
      expect(shown).toHaveLength(2);
      expect(shown[1]).toBe(3);
      seen.push(shown[0]!);
      // From the chunk's edge: nothing nearer than that is plain.
      if (d - SIZE / 2 < QUALITY.plants[0]!) expect(shown[0]).toBe(0);
    }
    expect(seen).toEqual([...seen].sort());
    expect(new Set(seen)).toEqual(new Set([0, 1, 2]));
  });

  it('are drawn as far as can be seen through the fog, and no further', () => {
    const chunked = bush();
    const chunk = chunked.group.children[0]!;
    const seenFrom = (d: number, fog?: number) => {
      chunked.update(new THREE.Vector3(50 + d, 2, 50), fog);
      return chunk.visible;
    };
    // Its nearest corner may be in sight for as long as the fog reaches it.
    expect(seenFrom(200 + SIZE / 2 - 1, 200)).toBe(true);
    expect(seenFrom(400, 200)).toBe(false);
    expect(seenFrom(RANGE - 1, 5000)).toBe(true);
    expect(seenFrom(RANGE + 1, 5000)).toBe(false);
    // With no word of the fog, out to its range.
    expect(seenFrom(RANGE - 1)).toBe(true);
    expect(seenFrom(RANGE + 1)).toBe(false);
  });
});
