/**
 * Game time, and how fast it runs. The player can run time faster when
 * nothing's happening; the railway is stepped in the same small steps at
 * any rate, just more of them each frame.
 */

/** The rates on offer: game seconds per real second. */
export const RATES = [1, 2, 4, 8] as const;
export type Rate = (typeof RATES)[number];

/** Longest simulation step, s: the railway's integration is tuned for about this. */
export const MAX_STEP = 1 / 30;
/** Most game time run in one frame, s: if frames fall behind, time slows rather than the steps growing. */
const MAX_FRAME = 0.8;

export class GameClock {
  private rateIndex = 0;

  constructor(
    /** Seconds since midnight. */
    public time = 13 * 3600,
  ) {}

  get rate(): Rate {
    return RATES[this.rateIndex]!;
  }

  /** Hours since midnight, wrapped to the day. */
  get hours(): number {
    return (((this.time / 3600) % 24) + 24) % 24;
  }

  setRate(rate: Rate): void {
    this.rateIndex = RATES.indexOf(rate);
  }

  /** One rate up or down; returns the new rate. */
  faster(): Rate {
    this.rateIndex = Math.min(RATES.length - 1, this.rateIndex + 1);
    return this.rate;
  }

  slower(): Rate {
    this.rateIndex = Math.max(0, this.rateIndex - 1);
    return this.rate;
  }

  /**
   * Run on by a frame of `realDt` seconds: returns the steps to simulate,
   * each no longer than MAX_STEP, totalling the game time that passed.
   */
  advance(realDt: number): number[] {
    const total = Math.min(Math.max(realDt, 0) * this.rate, MAX_FRAME);
    if (total <= 0) return [];
    const n = Math.ceil(total / MAX_STEP - 1e-9);
    this.time += total;
    return Array.from({ length: n }, () => total / n);
  }
}

/** 'HH.MM', the railway way. */
export function railwayTime(seconds: number): string {
  const m = Math.floor((((seconds / 60) % 1440) + 1440) % 1440);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}.${String(m % 60).padStart(2, '0')}`;
}
