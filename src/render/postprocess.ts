import * as THREE from 'three/webgpu';
import { float, max, mix, pass, reference, smoothstep, uniform, vec4 } from 'three/tsl';
import { QUALITY } from './quality';
import { ao } from 'three/addons/tsl/display/GTAONode.js';

/**
 * Ambient occlusion: the soft darkening where things meet or crowd close,
 * under the sleepers and the wheels, in the corners of the cab, along the
 * foot of a wall, the light of an overcast sky that can't reach in.
 *
 * Worked out on the screen (ground-truth AO, at half resolution or less) from the
 * depth of the one scene pass, so nothing is drawn twice; the normals are
 * found from the depth too, so the stones' painted relief doesn't count as
 * shape. It's laid over the picture and fades into the fog with distance,
 * as the fog already hides that detail; and before that where its reach comes
 * down to a dot or two on the screen, and all there'd be to see is the grain
 * it's sampled in: a lattice of dark points that goes along with the watcher. See-through things (smoke, halos)
 * write no depth, so they don't cast it; and smoke and steam leave in the
 * picture's alpha how much shows through them, so what's behind them isn't
 * shaded on top of them.
 */
export interface Occlusion {
  render(): void;
  /** Whether AO is on; off draws the scene unshaded. */
  enabled: boolean;
  /** The AO pass itself, for tuning. */
  readonly node: ReturnType<typeof ao>;
  /**
   * Close work, on the footplate: a shorter reach and more samples, so the
   * fittings shade the backhead behind them and each other, and the cab's
   * corners close in, without the whole cab going grey.
   */
  close(on: boolean): void;
}

/** `fades`: from the first of these distances to the second it's gone, m. */
const OUTSIDE = { radius: 0.6, thickness: 1, scale: 0.9, samples: 8, resolution: 0.5, fades: [35, 90] };
// Everything's close to on the footplate, so its shade's broad on the screen: fewer points will do, with more samples at each.
const FOOTPLATE = { radius: 0.22, thickness: 0.35, scale: 1.25, samples: 12, resolution: 0.35, fades: [5, 14] };
/** So little shade is the grain of it, even close to: on the flat, seen from low down. */
const GRAIN = 0.05;

export function createOcclusion(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): Occlusion {
  const fog = scene.fog as THREE.Fog;
  const scenePass = pass(scene, camera);
  const colour = scenePass.getTextureNode('output');
  const depth = scenePass.getTextureNode('depth');
  // No normals given: GTAO finds them from the depth.
  const occlusion = ao(depth, null as unknown as THREE.Node, camera);
  // Outside, half the default samples: barely different to look at, and cheaper.
  const [fadeFrom, fadeTo] = [uniform(0), uniform(1)];
  const tune = (t: typeof OUTSIDE) => {
    [fadeFrom.value, fadeTo.value] = t.fades as [number, number];
    occlusion.radius.value = t.radius;
    occlusion.thickness.value = t.thickness;
    occlusion.scale.value = t.scale;
    occlusion.samples.value = t.samples;
    occlusion.resolutionScale = t.resolution;
  };
  tune(OUTSIDE);

  const away = scenePass.getViewZNode().negate();
  const haze = smoothstep(reference('near', 'float', fog), reference('far', 'float', fog).mul(0.6), away);
  const lost = max(haze, smoothstep(fadeFrom, fadeTo, away));
  const occluded = float(1).sub(max(float(1).sub(occlusion.getTextureNode().r).sub(GRAIN), 0).div(1 - GRAIN));
  const shade = mix(float(1), mix(occluded, float(1), lost), colour.a);

  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputNode = vec4(colour.rgb.mul(shade), float(1));

  // Off, the same picture unshaded: drawn straight to the page, the smoke's alpha would let the page show through.
  const plain = new THREE.RenderPipeline(renderer);
  plain.outputNode = vec4(colour.rgb, float(1));

  const self: Occlusion = {
    enabled: QUALITY.occlusion,
    node: occlusion,
    close: (on) => tune(on ? FOOTPLATE : OUTSIDE),
    render() {
      if (self.enabled) pipeline.render();
      else plain.render();
    },
  };
  return self;
}
