import * as THREE from 'three/webgpu';
import { BARE, grassOn, hayOn, leavesDown, tillageOn, treeOn, type FieldKind, type GameDate, type Plant } from '../world';

/**
 * The colours of the time of year. Set once, before anything that grows is
 * drawn; with no date, everything has the colours it always had.
 */
let today: GameDate | null = null;
export const setSeason = (date: GameDate | null) => void (today = date);
/** Leaves are coming down. */
export const shedding = () => today !== null && leavesDown(today);

/** A number of a plant's own, 0 to 1, that's nothing to do with its shade or turn. */
const own = (p: Plant, k: number) => {
  const s = Math.sin(p.x * 12.9898 + p.z * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
/** So many are pines, hollies and yews, and as green in January. */
const EVERGREENS = 0.12;
const evergreen = (p: Plant) => own(p, 1) < EVERGREENS;

/** Without its leaves. */
export const isBare = (p: Plant) => today !== null && !evergreen(p) && treeOn(today, own(p, 2)).leaf < BARE;

const FRESH = new THREE.Color(0x5f8a2c);
const GOLDS = [new THREE.Color(0xa8741c), new THREE.Color(0x8c4a1a), new THREE.Color(0xb08a2a), new THREE.Color(0x6e4522)];
const TWIGS = new THREE.Color(0x4d4034);
const EVERGREEN = new THREE.Color(0x1f3322);

/** Its leaves are coming down now; and their colour. */
export const isShedding = (p: Plant) => {
  if (!shedding() || evergreen(p)) return false;
  const { leaf, gold } = treeOn(today!, own(p, 2));
  return leaf > BARE && gold > 0.3;
};
export const goldOf = (p: Plant) => GOLDS[Math.floor(own(p, 3) * GOLDS.length)]!;

/** Turn a tree's or a bush's summer colour to the season's; `bush`, drawn as a clump even when it's bare. */
export function inSeason(p: Plant, c: THREE.Color, bush = false): THREE.Color {
  if (!today) return c;
  if (evergreen(p)) return c.lerp(EVERGREEN, 0.7);
  const look = treeOn(today, own(p, 2));
  c.lerp(FRESH, 0.6 * look.fresh * Math.min(1, look.leaf * 2)).lerp(goldOf(p), 0.85 * look.gold);
  return bush ? c.lerp(TWIGS, 1 - look.leaf) : c;
}
/** The bark of a bare tree. */
export const twigColour = (p: Plant, c: THREE.Color) => c.setHSL(0.07, 0.12, 0.2 + 0.14 * p.shade);
/** Hedges a long way off. */
export const hedgeColour = (c: THREE.Color) => inSeason({ x: 3.7, z: 1.3, scale: 1, turn: 0, shade: 0.5 }, c, true);

/** A tuft of grass: lusher in May, straw in January. */
export function tuftColour(p: Plant, c: THREE.Color): THREE.Color {
  const g = today ? grassOn(today) : { lush: 0, sere: 0 };
  return c.setHSL(0.09 + p.shade * 0.08 + 0.05 * g.lush, 0.34 + 0.1 * g.lush - 0.08 * g.sere, 0.42 + p.shade * 0.2 - 0.05 * g.sere);
}

const LUSH = new THREE.Color(0x4f7a2e);
const SERE = new THREE.Color(0x6f6a45);
/** Grazed grass, a verge or a bank. */
export function grassColour(c: THREE.Color): THREE.Color {
  if (!today) return c;
  const g = grassOn(today);
  return c.lerp(LUSH, 0.4 * g.lush).lerp(SERE, 0.5 * g.sere);
}

const TILLED = { shoots: new THREE.Color(0x5f6a36), green: new THREE.Color(0x4c7030), ripe: new THREE.Color(0xb8944a), stubble: new THREE.Color(0xa08c58) };
const HAY = { short: new THREE.Color(0x586b38), growing: new THREE.Color(0x567a34), standing: new THREE.Color(0x84854a), mown: new THREE.Color(0x9a955c) };
const HEATHER = new THREE.Color(0x71506a);
const BRACKEN = new THREE.Color(0x80552f);
const LITTER = new THREE.Color(0x6b4a28);

/** A field's colour, from what it was; `shade`, its own number, 0 to 1. */
export function fieldColour(kind: FieldKind, shade: number, c: THREE.Color): THREE.Color {
  if (!today) return c;
  const vary = (shade * 7.31) % 1;
  if (kind === 'ploughed') {
    const t = tillageOn(today, vary);
    return t === 'plough' ? c : c.lerp(TILLED[t], 0.85);
  }
  if (kind === 'meadow') return grassColour(c.lerp(HAY[hayOn(today, vary)], 0.8));
  if (kind === 'wood') return c.lerp(LITTER, today.month >= 10 || today.month <= 4 ? 0.6 : 0);
  if (kind === 'rough') return moorColour(c);
  return grassColour(c);
}
/** The tops: heather in August, bracken brown from October. */
export function moorColour(c: THREE.Color): THREE.Color {
  if (!today) return c;
  if (today.month === 8 || (today.month === 9 && today.day < 15)) return c.lerp(HEATHER, 0.35);
  return c.lerp(BRACKEN, today.month >= 10 || today.month <= 3 ? 0.35 : 0);
}
