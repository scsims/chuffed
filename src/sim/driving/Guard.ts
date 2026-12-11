import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';

/**
 * The guard in his van at the back of the train: while the engine's off it
 * (shunting a yard, say) he screws his handbrake down so the train can't run
 * away, and he takes it off again once an engine's coupled back on.
 */
export class Guard {
  private holding = false;

  constructor(
    readonly railway: Railway,
    readonly van: Vehicle,
  ) {}

  update(): void {
    const engineOn = this.railway.coupledSet(this.van).some((v) => v.engine);
    if (!engineOn && !this.holding) {
      this.van.handBrakeOn = true;
      this.holding = true;
    } else if (engineOn && this.holding) {
      this.van.handBrakeOn = false;
      this.holding = false;
    }
  }
}
