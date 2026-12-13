/**
 * A steam whistle: a bell whistle, a brass cup that steam blows across the
 * lip of, like an organ pipe. What makes it sound like one:
 *
 * - a strong fundamental with weak harmonics, and a second voice a few
 *   cents off it, so the note beats and shimmers;
 * - breath: steam noise, some of it tuned by the bell (a narrow band at
 *   the note) and some a broad hiss;
 * - the note wavers, the steam never quite steady;
 * - opening the valve, a breathy chiff before the bell speaks, then the
 *   pitch rising as the steam builds; shutting, the pitch sagging as the
 *   note dies away;
 * - pitch and loudness follow boiler pressure;
 * - far off, the top end is lost to the air and more of what arrives is
 *   echo off the buildings.
 */
export interface WhistleSound {
  /** Open (true) or shut, with the boiler's pressure as a fraction of working pressure. */
  update(open: boolean, pressure: number, gain: number, pan: number, distance: number): void;
  /** Done with: stop and unplug it all. */
  dispose(): void;
}

/** The partials of the bell: [multiple of the note, level, detune cents]. */
const PARTIALS: Array<[number, number, number]> = [
  [1, 0.5, 0],
  [1, 0.3, 7],
  [2, 0.12, 3],
  [3, 0.05, -4],
  [4.02, 0.02, 0],
];

/**
 * The partials of a hooter: a long pipe stopped at the top, like an organ's
 * stopped flue, so its odd harmonics speak and the even ones hardly; hollow
 * and deep, its two voices beating slower.
 */
const HOOTER_PARTIALS: Array<[number, number, number]> = [
  [1, 0.55, 0],
  [1, 0.28, -4],
  [3, 0.11, 2],
  [2, 0.03, 0],
  [5, 0.035, -3],
];

export function createWhistle(ctx: AudioContext, noise: AudioBuffer, destination: AudioNode, reverb: AudioNode, note: number, kind: 'bell' | 'hooter' = 'bell'): WhistleSound {
  // Out: level → air (a lowpass that closes with distance) → pan, to the mix and the echo.
  const level = ctx.createGain();
  level.gain.value = 0;
  const air = ctx.createBiquadFilter();
  air.type = 'lowpass';
  air.frequency.value = 12000;
  const pan = ctx.createStereoPanner();
  const send = ctx.createGain();
  send.gain.value = 0.2;
  level.connect(air).connect(pan).connect(destination);
  pan.connect(send).connect(reverb);

  // The waver: slow noise on every partial's pitch.
  const wobble = ctx.createBufferSource();
  wobble.buffer = noise;
  wobble.loop = true;
  wobble.playbackRate.value = 0.05;
  const slow = ctx.createBiquadFilter();
  slow.type = 'lowpass';
  slow.frequency.value = 6;
  const depth = ctx.createGain();
  depth.gain.value = note * 0.05;
  wobble.connect(slow).connect(depth);
  wobble.start();

  const oscillators = (kind === 'hooter' ? HOOTER_PARTIALS : PARTIALS).map(([multiple, amplitude, cents]) => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = note * multiple * 0.9;
    osc.detune.value = cents;
    const g = ctx.createGain();
    g.gain.value = amplitude;
    osc.connect(g).connect(level);
    const d = ctx.createGain();
    d.gain.value = multiple;
    depth.connect(d).connect(osc.frequency);
    osc.start();
    return { osc, multiple };
  });

  // Breath: tuned by the bell, and a broad hiss of steam.
  const breathSource = ctx.createBufferSource();
  breathSource.buffer = noise;
  breathSource.loop = true;
  const tuned = ctx.createBiquadFilter();
  tuned.type = 'bandpass';
  tuned.frequency.value = note;
  tuned.Q.value = kind === 'hooter' ? 5 : 9;
  const tunedLevel = ctx.createGain();
  tunedLevel.gain.value = 0.55;
  const hiss = ctx.createBiquadFilter();
  hiss.type = 'highpass';
  hiss.frequency.value = 2500;
  const hissLevel = ctx.createGain();
  hissLevel.gain.value = 0.05;
  breathSource.connect(tuned).connect(tunedLevel).connect(level);
  breathSource.connect(hiss).connect(hissLevel).connect(level);
  breathSource.start(0, Math.random() * 1.5);

  let wasOpen = false;
  return {
    update(open, pressure, gain, panning, distance) {
      const now = ctx.currentTime;
      const p = Math.max(0, Math.min(1.05, pressure));
      const pitch = note * (0.9 + 0.1 * p);
      if (open && !wasOpen) {
        // The chiff: steam rushes in before the bell speaks.
        const chiff = ctx.createBufferSource();
        chiff.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = note * 2.2;
        bp.Q.value = 1.5;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, now);
        env.gain.linearRampToValueAtTime(0.5, now + 0.015);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        chiff.connect(bp).connect(env).connect(level);
        chiff.start(now, Math.random());
        chiff.stop(now + 0.15);
        // The pitch starts low and rises as the steam builds.
        for (const { osc, multiple } of oscillators) {
          osc.frequency.cancelScheduledValues(now);
          osc.frequency.setValueAtTime(pitch * multiple * 0.88, now);
          osc.frequency.setTargetAtTime(pitch * multiple, now + 0.03, 0.09);
        }
        tuned.frequency.setTargetAtTime(pitch, now, 0.09);
      } else if (open) {
        for (const { osc, multiple } of oscillators) osc.frequency.setTargetAtTime(pitch * multiple, now, 0.2);
        tuned.frequency.setTargetAtTime(pitch, now, 0.2);
      } else if (wasOpen) {
        // Shutting off: the note sags as it dies.
        for (const { osc, multiple } of oscillators) osc.frequency.setTargetAtTime(pitch * multiple * 0.93, now, 0.1);
      }
      wasOpen = open;
      const loudness = (0.3 + 0.12 * p) * gain;
      level.gain.setTargetAtTime(open ? loudness : 0, now, open ? 0.03 : 0.07);
      pan.pan.setTargetAtTime(panning, now, 0.05);
      air.frequency.setTargetAtTime(Math.max(1500, 14000 / (1 + distance / 150)), now, 0.1);
      // Far off, the echo is most of it.
      send.gain.setTargetAtTime(0.18 + 0.5 * (1 - gain), now, 0.1);
    },
    dispose() {
      for (const s of [wobble, breathSource, ...oscillators.map((o) => o.osc)]) s.stop();
      for (const n of [level, air, pan, send, depth]) n.disconnect();
    },
  };
}

/**
 * The echo of a town: a short burst of early reflections off nearby walls,
 * then a two-second diffuse tail, stereo.
 */
export function townImpulse(ctx: AudioContext): AudioBuffer {
  const seconds = 2.4;
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) {
      const t = i / ctx.sampleRate;
      data[i] = (Math.random() * 2 - 1) * 0.35 * Math.exp(-t * 2.6) * Math.min(1, t / 0.02);
    }
    // Early reflections: walls a few tens of metres off.
    for (const [t, a] of [
      [0.07, 0.5],
      [0.13, 0.35],
      [0.21, 0.3],
      [0.34, 0.22],
      [0.52, 0.15],
    ] as const) {
      const at = Math.floor((t + c * 0.011) * ctx.sampleRate);
      for (let k = 0; k < 40; k++) data[at + k] = (data[at + k] ?? 0) + a * (1 - k / 40) * (k % 2 ? -1 : 1);
    }
  }
  return buffer;
}
