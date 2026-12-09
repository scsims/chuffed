import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** Smoky, overcast northern-industrial light. */
export const SMOG = 0xb9b3a2;

export interface World {
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  /** Change the light, fog and ground for the weather: 0 dry, 1 pouring. */
  setWetness(wetness: number): void;
}

/** Sky and fog for dry smog and for heavy rain; drizzle falls between. */
const WEATHER = {
  dry: { sky: new THREE.Color(SMOG), near: 40, far: 460, ground: new THREE.Color(0x4b463d), roughness: 1, sun: 1.1 },
  wet: { sky: new THREE.Color(0x8e8e88), near: 18, far: 260, ground: new THREE.Color(0x2f2d2a), roughness: 0.35, sun: 0.35 },
};

export async function createWorld(container: HTMLElement): Promise<World> {
  const renderer = new THREE.WebGPURenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);
  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SMOG);
  scene.fog = new THREE.Fog(SMOG, 40, 460);

  scene.add(new THREE.HemisphereLight(0xd8d2c0, 0x3a342c, 1.6));
  const sun = new THREE.DirectionalLight(0xffe6bf, 1.1);
  sun.position.set(-80, 120, -60);
  scene.add(sun);

  const groundMaterial = new THREE.MeshStandardMaterial({ color: 0x4b463d, roughness: 1 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.01;
  scene.add(ground);

  const camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.1, 2000);
  // Above the tallest roofs, looking along the yard from the south-west.
  camera.position.set(-35, 35, 30);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.target.set(0, 0, 0);

  window.addEventListener('resize', () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  });

  const fog = scene.fog as THREE.Fog;
  const sky = scene.background as THREE.Color;
  const setWetness = (wetness: number) => {
    const w = Math.min(Math.max(wetness, 0), 1);
    const { dry, wet } = WEATHER;
    sky.lerpColors(dry.sky, wet.sky, w);
    fog.color.copy(sky);
    fog.near = dry.near + (wet.near - dry.near) * w;
    fog.far = dry.far + (wet.far - dry.far) * w;
    groundMaterial.color.lerpColors(dry.ground, wet.ground, w);
    groundMaterial.roughness = dry.roughness + (wet.roughness - dry.roughness) * w;
    sun.intensity = dry.sun + (wet.sun - dry.sun) * w;
  };

  return { renderer, scene, camera, controls, setWetness };
}
