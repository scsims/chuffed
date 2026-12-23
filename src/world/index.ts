import { poseAlong, type Track } from '../sim';
import type { Vec2 } from './city';

export * from './city';
export * from './towns';
export * from './townBounds';
export * from './random';
export * from './PointField';
export * from './network';
export * from './regions';
export * from './calendar';
export * from './weather';
export * from './leaves';
export * from './seasons';
export * from './sun';
export * from './exposure';
export * from './places';
export * from './dayTimetable';
export * from './diagrams';
export * from './duties';
export * from './pilotJobs';
export * from './happenings';
export * from './specials';
export * from './standingStock';
export * from './breakdown';
export * from './conditions';
export * from './racecourse';
export * from './venues';
export * from './docks';
export * from './dockShipping';
export * from './dockTug';
export * from './dockArm';
export * from './industryPlaces';
export * from './ironBridges';
export * from './moorings';
export * from './dockWork';
export * from './harbour';
export * from './fishQuay';
export * from './insetTrack';
export * from './extent';
export * from './craft';
export * from './coast';
export * from './seaside';
export * from './yardKinds';
export * from './roadVehicles';
export * from './vegetation';
export * from './bridges';
export * from './air';
export * from './dale';
export * from './terrain';
export * from './country';
export * from './blocks';
export * from './boundaries';
export * from './levelCrossings';
export * from './shipping';
export * from './worksGround';
export * from './platelayers';
export * from './stabling';

/** Points every `step` metres along every piece of track, to keep the city off the railway. */
export function sampleTrack(track: Track, step = 5): Vec2[] {
  const out: Vec2[] = [];
  for (const seg of track.segments) {
    const n = Math.max(1, Math.ceil(seg.length / step));
    for (let i = 0; i <= n; i++) {
      const p = poseAlong(seg.geometry, (seg.length * i) / n);
      out.push({ x: p.x, z: p.z });
    }
  }
  return out;
}
export * from './lines';
