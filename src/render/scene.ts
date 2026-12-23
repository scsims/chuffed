import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { QUALITY } from './quality';
import { SIGHT, type Clarity, type Extent } from '../world';
import type { GameDate } from '../world/calendar';
import { daylightAt, sunDirection, type Daylight } from './daylight';
import { float, mix, normalWorldGeometry, smoothstep, uniform, vec2 } from 'three/tsl';
import { smoothNoise } from './noise';
import { createGroundMaterial, groundWetness, skyInWater } from './ground';
import { setLampsLit } from './lighting';
import { groundWithHole } from './waterMesh';

/** Smoky, overcast northern-industrial light. */
export const SMOG = 0xb9b3a2;

/** What there is to see of the weather, each 0 to 1: `wet`, the rain and what it lies on. */
export interface Look {
  wet: number;
  cloud: number;
  fog: number;
  snow: number;
  /** The ground's white with it. */
  white?: number;
}

/** A sky with this much cloud has its usual few; past `grey` it closes over, and by `shut` there's no blue left. */
const CLOUD = { few: 0.3, grey: 0.6, shut: 0.95 };
/** What can be seen in the thickest fog and in heavy snow, m; and their colours. */
const FOG = { sight: 85, colour: new THREE.Color(0xc3c5c2) };
const SNOW = { sight: 230, colour: new THREE.Color(0xaeb3b8) };
const SNOWLIGHT = new THREE.Color(0xdfe6ee);
/** How blue the mill country's sky gets, out of the smoke. */
const UPLAND = 0.6;

export interface World {
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  /** The smoggy sky over dark ground, prefiltered, for shiny things to reflect. */
  environment: THREE.Texture;
  /** Change the light, the sky, the fog and the ground for the weather. */
  setWeather(weather: Look): void;
  /** Change how far can be seen for where the camera is (see `Air`). */
  setAir(air: Clarity): void;
  /** Lay the ground as far as it has to go, with the river and docks, and any sea (each an outline in the ground plane), cut out of it. */
  cutGround(water: Array<Array<{ x: number; z: number }>>, extent: Extent): void;
  /** Move the sun (or the moon) and light the lamps for a time of day, hours 0–24, on a date (or a day with none). */
  setTimeOfDay(hours: number, date?: GameDate | null): Daylight;
}

/** Sky and fog for dry smog and for heavy rain; drizzle falls between. The distances are a town's: out of it, both lengthen with the sight. */
const WEATHER = {
  dry: { sky: new THREE.Color(SMOG), near: 40, far: 460, sun: 1.1 },
  wet: { sky: new THREE.Color(0x8e8e88), near: 18, far: 260, sun: 0.35 },
};

/**
 * Night: no stars through the smoke, only the town's own lamps and furnaces
 * lighting it from beneath, a dull brown-orange; a little thin moonlight.
 */
const NIGHT = {
  sky: new THREE.Color(0x2a241f),
  wetSky: new THREE.Color(0x232220),
  hemiSky: new THREE.Color(0x4a4442),
  hemiGround: new THREE.Color(0x1a1612),
  hemi: 0.6,
  moon: new THREE.Color(0x8c98b4),
  moonIntensity: 0.25,
};
/** The same skies out of the smoke, up in the hills: cooler and paler by day, and at night blue-black, with no lamps beneath it. */
const CLEAR = { dry: new THREE.Color(0xb3bfc6), wet: new THREE.Color(0x8d959b), night: new THREE.Color(0x171a20) };
const DAY = { hemiSky: new THREE.Color(0xd8d2c0), hemiGround: new THREE.Color(0x3a342c), hemi: 1.6 };
/** The low sun reddened by the smoke. */
const DUSK = { sky: new THREE.Color(0xb98d6e), sun: new THREE.Color(0xff9a58) };
const SUN = new THREE.Color(0xffe6bf);
/** A fair day by the sea, with no smoke: a blue sky paling to the horizon, a little high cloud, and a strong clear sun. */
const FAIR = {
  horizon: new THREE.Color(0xbfd4df),
  zenith: new THREE.Color(0x5f93c4),
  cloud: new THREE.Color(0xf3f4f2),
  hemiSky: new THREE.Color(0xd5e2ee),
  hemiGround: new THREE.Color(0x6b6250),
  hemi: 1.9,
  sun: new THREE.Color(0xfff0d6),
  sunlight: 2.7,
};


/** `fairSky`: it has the coast's weather, not the mill towns'. */
export async function createWorld(container: HTMLElement, fairSky = false): Promise<World> {
  // The faster graphics card, where there are two (Chrome on Windows takes no notice: there it's for Windows's own settings).
  const renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY.dots));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);
  await renderer.init();

  const scene = new THREE.Scene();
  // It never moves; and while three thinks it might, it works out again where everything in it is, every frame.
  scene.matrixAutoUpdate = false;
  scene.background = new THREE.Color(SMOG);
  scene.fog = new THREE.Fog(SMOG, 40, 460);

  const hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemi);
  scene.add(hemi);
  // The sun by day and the moon by night: one light, so it moves round the sky.
  const sun = new THREE.DirectionalLight(SUN, 1.1);
  sun.position.set(-80, 120, -60);
  scene.add(sun);

  // Pushed back a little behind what lies on it: a long way off, the depths of the two can't be told apart.
  const earth = createGroundMaterial();
  earth.polygonOffset = true;
  earth.polygonOffsetFactor = 1;
  earth.polygonOffsetUnits = 4;
  const ground = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(20000, 20000), earth);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.01;
  scene.add(ground);

  const camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.1, 4000);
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
  /** How fair it is, 0 to 1: the blue of the sky over the horizon's colour. */
  const fairness = uniform(0);
  /** More cloud than the usual few, or less. */
  const cover = uniform(0);
  const [horizon, zenith, cloud] = [uniform(new THREE.Color()), uniform(FAIR.zenith.clone()), uniform(FAIR.cloud.clone())];
  {
    const up = normalWorldGeometry.normalize();
    // The clouds lie on a level sheet, closer together the lower they're seen.
    const at = vec2(up.x, up.z).div(up.y.max(0).add(0.09));
    const billows = smoothNoise(at, 1.9).mul(0.6).add(smoothNoise(at, 0.63, 1).mul(0.3)).add(smoothNoise(at, 0.21, 2).mul(0.14));
    const clouds = smoothstep(0.02, 0.5, billows.add(cover)).mul(smoothstep(0.015, 0.16, up.y)).mul(0.8);
    const blue = smoothstep(0, 0.55, up.y).pow(float(0.8));
    scene.backgroundNode = mix(mix(horizon, zenith, blue.mul(fairness)), cloud, clouds.mul(fairness));
  }
  let look: Look = { wet: 0, cloud: CLOUD.few, fog: 0, snow: 0 };
  let light = daylightAt(13);
  let air: Clarity = { sight: SIGHT.town, clear: 0 };
  const day = new THREE.Color();
  const dark = new THREE.Color();
  const apply = () => {
    const w = look.wet;
    const shut = THREE.MathUtils.smoothstep(look.cloud, CLOUD.grey, CLOUD.shut);
    const open = (1 - w) * (1 - shut) * (1 - look.fog) * (1 - Math.min(1, look.snow * 3));
    const { dry, wet } = WEATHER;
    const d = light.daylight;
    // The sky: the weather's colour by day, reddened at dusk, brown-black by night.
    const clear = Math.sqrt(air.clear);
    day.lerpColors(dry.sky, wet.sky, w).lerp(dark.lerpColors(CLEAR.dry, CLEAR.wet, w), clear).lerp(DUSK.sky, light.glow * 0.55 * (1 - 0.7 * w));
    dark.copy(w > 0.5 ? NIGHT.wetSky : NIGHT.sky).lerp(CLEAR.night, clear);
    const fair = open * (fairSky ? 1 : UPLAND * air.clear) * (1 - 0.75 * light.glow) * d;
    day.lerp(FAIR.horizon, fair).lerp(SNOW.colour, Math.min(1, look.snow * 2) * 0.7).lerp(FOG.colour, look.fog * 0.8);
    cover.value = (look.cloud - CLOUD.few) * 0.9;
    sky.lerpColors(dark, day, d);
    horizon.value.copy(sky);
    fairness.value = fair;
    fog.color.copy(sky);
    const nightFog = (0.75 + 0.25 * d) * (air.sight / SIGHT.town) * QUALITY.sight;
    fog.near = (dry.near + (wet.near - dry.near) * w) * nightFog;
    fog.far = (dry.far + (wet.far - dry.far) * w) * nightFog;
    // Snow and fog close it in, however clear the air is behind them.
    for (const [k, sight] of [[look.snow, SNOW.sight], [look.fog, FOG.sight]] as const) {
      if (k <= 0 || fog.far <= sight) continue;
      fog.far *= (sight / fog.far) ** Math.min(1, k);
      fog.near = Math.min(fog.near, fog.far * 0.08);
    }
    groundWetness.value = w;
    skyInWater.value.copy(sky);

    hemi.color.lerpColors(NIGHT.hemiSky, DAY.hemiSky, d);
    hemi.groundColor.lerpColors(NIGHT.hemiGround, DAY.hemiGround, d);
    hemi.intensity = NIGHT.hemi + (DAY.hemi - NIGHT.hemi) * d;
    if (fair > 0) {
      hemi.color.lerp(FAIR.hemiSky, fair);
      hemi.groundColor.lerp(FAIR.hemiGround, fair);
      hemi.intensity += (FAIR.hemi - hemi.intensity) * fair;
    }

    // Snow lying throws the light back up.
    const white = look.white ?? 0;
    if (white > 0) {
      hemi.color.lerp(SNOWLIGHT, 0.6 * white * d);
      hemi.groundColor.lerp(SNOWLIGHT, 0.5 * white * d);
      hemi.intensity *= 1 + 0.45 * white;
    }

    const sunUp = Math.max(0, Math.min(1, (light.elevation + 0.02) / 0.15));
    const weatherSun = (dry.sun + (wet.sun - dry.sun) * w) * (1 - 0.55 * Math.max(shut, look.fog));
    if (sunUp > 0) {
      const [x, y, z] = sunDirection(light);
      sun.position.set(x * 150, Math.max(y, 0.02) * 150, z * 150);
      sun.color.lerpColors(SUN, DUSK.sun, light.glow);
      sun.intensity = weatherSun * sunUp;
      if (fair > 0) {
        sun.color.lerp(FAIR.sun, fair);
        sun.intensity += (FAIR.sunlight * sunUp - sun.intensity) * fair;
      }
    } else {
      // The moon, opposite the sun and high, when the cloud lets it through.
      const [x, , z] = sunDirection(light);
      sun.position.set(-x * 80, 120, -z * 80);
      sun.color.copy(NIGHT.moon);
      sun.intensity = NIGHT.moonIntensity * (1 - 0.8 * Math.max(w, shut)) * (1 - d);
    }
    // Smoke, steam and rain are lit by the sky, not by the lights.
    setLampsLit(light.lamps, 0.13 + 0.87 * d);
  };
  const setAir = (a: Clarity) => {
    if (Math.abs(a.sight - air.sight) < 1) return;
    air = a;
    apply();
  };
  const setWeather = (weather: Look) => {
    look = weather;
    apply();
  };
  const cutGround = (water: Array<Array<{ x: number; z: number }>>, extent: Extent) => {
    ground.geometry.dispose();
    ground.geometry = groundWithHole(water, extent);
    ground.rotation.x = 0;
  };
  const setTimeOfDay = (hours: number, date: GameDate | null = null) => {
    light = daylightAt(hours, date);
    apply();
    return light;
  };
  apply();

  return { renderer, scene, camera, controls, environment: skyEnvironment(renderer), setWeather, setTimeOfDay, setAir, cutGround };
}

/**
 * A sphere of sky for reflections: bright smog overhead, the haze at the
 * horizon, the sooty town below. Prefiltered so rough surfaces get a soft
 * sheen and smooth ones a sharper one.
 */
function skyEnvironment(renderer: THREE.WebGPURenderer): THREE.Texture {
  const geometry = new THREE.SphereGeometry(10, 32, 16);
  const colours: number[] = [];
  const pos = geometry.getAttribute('position');
  const top = new THREE.Color(0xd9d3c2);
  const horizon = new THREE.Color(SMOG);
  const ground = new THREE.Color(0x2e2a25);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 10;
    if (y >= 0) c.lerpColors(horizon, top, Math.pow(y, 0.6));
    else c.lerpColors(horizon, ground, Math.min(1, -y * 4));
    colours.push(c.r, c.g, c.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  const sky = new THREE.Scene();
  sky.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(sky, 0);
  pmrem.dispose();
  geometry.dispose();
  return target.texture;
}
