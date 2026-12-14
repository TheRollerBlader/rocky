/**
 * Strict TypeScript data contracts and invariant validators for RASP (.eng)
 * and RockSim (.rse) solid rocket motor thrust curves and impulse classes.
 *
 * Bridges motor database parsing with the 6-DOF/RK4 trajectory simulator
 * and interactive ThrustCurveVisualizer component.
 */

export type MotorFileFormat = 'rasp_eng' | 'rocksim_rse';

export type MotorImpulseClass =
  | 'A'
  | 'B'
  | 'C'
  | 'D'
  | 'E'
  | 'F'
  | 'G'
  | 'H'
  | 'I'
  | 'J'
  | 'K'
  | 'L';

export interface ThrustSamplePoint {
  readonly timeSec: number;
  readonly thrustNewtons: number;
}

export interface RocketMotorCurveSpec {
  readonly motorId: string;
  readonly manufacturer: string;
  readonly designation: string;
  readonly format: MotorFileFormat;
  readonly diameterMm: number;
  readonly lengthMm: number;
  readonly propellantMassKg: number;
  readonly totalMassKg: number;
  readonly delaysSec: readonly number[];
  readonly samples: readonly ThrustSamplePoint[];
}

export interface MotorCurveSummary {
  readonly totalImpulseNs: number;
  readonly averageThrustN: number;
  readonly peakThrustN: number;
  readonly burnTimeSec: number;
  readonly impulseClass: MotorImpulseClass;
  readonly specificImpulseSec: number;
}

const STANDARD_GRAVITY_MPS2 = 9.80665;

const IMPULSE_BOUNDS: readonly { readonly cls: MotorImpulseClass; readonly maxNs: number }[] = [
  { cls: 'A', maxNs: 2.5 },
  { cls: 'B', maxNs: 5.0 },
  { cls: 'C', maxNs: 10.0 },
  { cls: 'D', maxNs: 20.0 },
  { cls: 'E', maxNs: 40.0 },
  { cls: 'F', maxNs: 80.0 },
  { cls: 'G', maxNs: 160.0 },
  { cls: 'H', maxNs: 320.0 },
  { cls: 'I', maxNs: 640.0 },
  { cls: 'J', maxNs: 1280.0 },
  { cls: 'K', maxNs: 2560.0 },
  { cls: 'L', maxNs: 5120.0 },
];

/**
 * Classifies total impulse in Newton-seconds into NAR/Tripoli impulse letter class.
 */
export function classifyMotorImpulse(totalImpulseNs: number): MotorImpulseClass {
  if (!Number.isFinite(totalImpulseNs) || totalImpulseNs <= 0) {
    return 'A';
  }
  for (const band of IMPULSE_BOUNDS) {
    if (totalImpulseNs <= band.maxNs) {
      return band.cls;
    }
  }
  return 'L';
}

/**
 * Runtime type guard enforcing strictly monotonic sample timestamps and physical mass bounds.
 */
export function isRocketMotorCurveSpec(val: unknown): val is RocketMotorCurveSpec {
  if (!val || typeof val !== 'object') return false;
  const m = val as Record<string, unknown>;

  if (typeof m.motorId !== 'string' || m.motorId.trim().length === 0) return false;
  if (typeof m.manufacturer !== 'string' || m.manufacturer.trim().length === 0) return false;
  if (typeof m.designation !== 'string' || m.designation.trim().length === 0) return false;
  if (m.format !== 'rasp_eng' && m.format !== 'rocksim_rse') return false;

  const positiveFields = ['diameterMm', 'lengthMm', 'propellantMassKg', 'totalMassKg'] as const;
  for (const field of positiveFields) {
    const num = m[field];
    if (typeof num !== 'number' || !Number.isFinite(num) || num <= 0) {
      return false;
    }
  }

  if ((m.totalMassKg as number) < (m.propellantMassKg as number)) {
    return false;
  }

  if (!Array.isArray(m.delaysSec) || !m.delaysSec.every((d) => typeof d === 'number' && Number.isFinite(d) && d >= 0)) {
    return false;
  }

  if (!Array.isArray(m.samples) || m.samples.length < 2) return false;

  let prevTime = -Infinity;
  for (const sample of m.samples) {
    if (!sample || typeof sample !== 'object') return false;
    const s = sample as Record<string, unknown>;
    if (typeof s.timeSec !== 'number' || !Number.isFinite(s.timeSec) || s.timeSec < 0) return false;
    if (typeof s.thrustNewtons !== 'number' || !Number.isFinite(s.thrustNewtons) || s.thrustNewtons < 0) {
      return false;
    }
    if (s.timeSec <= prevTime) return false;
    prevTime = s.timeSec;
  }

  return true;
}

/**
 * Integrates total impulse using the trapezoidal rule and derives motor performance metrics.
 */
export function summarizeMotorCurve(spec: RocketMotorCurveSpec): MotorCurveSummary {
  let totalImpulseNs = 0;
  let peakThrustN = 0;

  for (let i = 0; i < spec.samples.length; i++) {
    const curr = spec.samples[i];
    if (curr.thrustNewtons > peakThrustN) {
      peakThrustN = curr.thrustNewtons;
    }
    if (i > 0) {
      const prev = spec.samples[i - 1];
      const dt = curr.timeSec - prev.timeSec;
      totalImpulseNs += 0.5 * (prev.thrustNewtons + curr.thrustNewtons) * dt;
    }
  }

  const firstTime = spec.samples[0].timeSec;
  const lastTime = spec.samples[spec.samples.length - 1].timeSec;
  const burnTimeSec = Math.max(1e-6, lastTime - firstTime);
  const averageThrustN = totalImpulseNs / burnTimeSec;
  const specificImpulseSec = totalImpulseNs / (spec.propellantMassKg * STANDARD_GRAVITY_MPS2);

  return {
    totalImpulseNs: Number(totalImpulseNs.toFixed(3)),
    averageThrustN: Number(averageThrustN.toFixed(3)),
    peakThrustN: Number(peakThrustN.toFixed(3)),
    burnTimeSec: Number(burnTimeSec.toFixed(4)),
    impulseClass: classifyMotorImpulse(totalImpulseNs),
    specificImpulseSec: Number(specificImpulseSec.toFixed(2)),
  };
}
