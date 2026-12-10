import * as THREE from 'three/webgpu';
import { float, mix, pass, reference, smoothstep, vec4 } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';

/**
 * Ambient occlusion: the soft darkening where things meet or crowd close,
 * under the sleepers and the wheels, in the corners of the cab, along the
 * foot of a wall, the light of an overcast sky that can't reach in.
 *
 * Worked out on the screen (ground-truth AO, at half resolution) from the
 * depth of the one scene pass, so nothing is drawn twice; the normals are
 * found from the depth too, so the stones' painted relief doesn't count as
 * shape. It's laid over the picture and fades into the fog with distance,
 * as the fog already hides that detail. See-through things (smoke, halos)
 * write no depth, so they neither cast it nor take it.
 */
export interface Occlusion {
  render(): void;
  /** Whether AO is on; off draws the scene straight. */
  enabled: boolean;
  /** The AO pass itself, for tuning. */
  readonly node: ReturnType<typeof ao>;
}

export function createOcclusion(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): Occlusion {
  const fog = scene.fog as THREE.Fog;
  const scenePass = pass(scene, camera);
  const colour = scenePass.getTextureNode('output');
  const depth = scenePass.getTextureNode('depth');
  // No normals given: GTAO finds them from the depth.
  const occlusion = ao(depth, null as unknown as THREE.Node, camera);
  occlusion.resolutionScale = 0.5;
  occlusion.radius.value = 0.6;
  occlusion.thickness.value = 1;
  occlusion.scale.value = 0.9;
  // Half the default: barely different to look at, and cheaper.
  occlusion.samples.value = 8;

  const haze = smoothstep(reference('near', 'float', fog), reference('far', 'float', fog).mul(0.6), scenePass.getViewZNode().negate());
  const shade = mix(occlusion.getTextureNode().r, float(1), haze);

  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputNode = vec4(colour.rgb.mul(shade), colour.a);

  const self: Occlusion = {
    enabled: true,
    node: occlusion,
    render() {
      if (self.enabled) pipeline.render();
      else renderer.render(scene, camera);
    },
  };
  return self;
}
