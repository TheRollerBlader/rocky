import { getAirDensityKgM3, type FlightPhase } from './physicsTypes';
import {
  ARC_DUAL_DEPLOY_PRESET,
  validateDualDeploymentConfig,
  type DualDeploymentConfig,
  type ParachuteStageSpec,
} from './recoveryConfigSchema';

const GRAVITY_MPS2 = 9.80665;

export interface DescentSample {
  readonly timeSec: number;
  readonly altitudeAglMeters: number;
  readonly verticalVelocityMps: number; // Negative = descending
  readonly downrangeMeters: number;
  readonly dynamicPressurePa: number;
  readonly phase: Extract<FlightPhase, 'apogee' | 'drogue_descent' | 'main_descent' | 'landed'>;
}

export interface DualDeploymentSimParams {
  readonly dryMassKg: number;
  readonly windSpeedMps?: number;
  readonly ascentTimeSec?: number;
  readonly initialAltitudeAglMeters?: number;
  readonly timeStepSec?: number;
  readonly config?: DualDeploymentConfig;
}

export interface DualDeploymentSimResult {
  readonly profileId: string;
  readonly descentDurationSec: number;
  readonly totalFlightTimeSec: number;
  readonly drogueDurationSec: number;
  readonly mainDurationSec: number;
  readonly mainDeployAltitudeMeters: number;
  readonly mainDeployVelocityMps: number;
  readonly touchdownVelocityMps: number;
  readonly touchdownKineticEnergyJ: number;
  readonly downrangeDriftMeters: number;
  readonly arcFlightWindowCompliant: boolean;
  readonly samples: readonly DescentSample[];
}

function parachuteDragAreaM2(stage: ParachuteStageSpec): number {
  const radius = stage.diameterMeters / 2;
  const canopyArea = Math.PI * radius * radius;
  return stage.dragCoefficient * canopyArea;
}

function verticalAcceleration(
  altitudeM: number,
  velocityMps: number,
  massKg: number,
  cdA: number
): number {
  const rho = getAirDensityKgM3(altitudeM);
  // Drag opposes motion: for negative (downward) velocity, drag acts upward (+).
  const dragForce = -0.5 * rho * velocityMps * Math.abs(velocityMps) * cdA;
  return -GRAVITY_MPS2 + dragForce / massKg;
}

/**
 * Integrates 1-DOF vertical parachute descent + horizontal wind drift using
 * 4th-order Runge-Kutta (RK4) from apogee through drogue and main chute stages.
 */
export function simulateDualDeploymentDescent(
  params: DualDeploymentSimParams
): DualDeploymentSimResult {
  const config = params.config ?? ARC_DUAL_DEPLOY_PRESET;
  const validation = validateDualDeploymentConfig(config);
  if (!validation.valid) {
    throw new Error(`Invalid DualDeploymentConfig: ${validation.errors.join('; ')}`);
  }

  if (!Number.isFinite(params.dryMassKg) || params.dryMassKg <= 0) {
    throw new Error('dryMassKg must be a positive finite number');
  }

  const dt = params.timeStepSec ?? 0.05;
  if (!Number.isFinite(dt) || dt <= 0 || dt > 1.0) {
    throw new Error('timeStepSec must be in (0, 1.0]');
  }

  const windSpeedMps = params.windSpeedMps ?? 0;
  if (!Number.isFinite(windSpeedMps) || windSpeedMps < 0) {
    throw new Error('windSpeedMps must be a non-negative finite number');
  }

  const ascentTimeSec = params.ascentTimeSec ?? 0;
  let altitude = params.initialAltitudeAglMeters ?? config.targetApogeeMeters;
  if (!Number.isFinite(altitude) || altitude <= 0) {
    throw new Error('initialAltitudeAglMeters must be positive');
  }

  const drogueCdA = parachuteDragAreaM2(config.drogue);
  const mainCdA = parachuteDragAreaM2(config.main);

  let velocity = 0;
  let elapsed = 0;
  let downrange = 0;
  let mainDeployed = altitude <= config.main.deployAltitudeAglMeters;
  let drogueDurationSec = 0;
  let mainDeployVelocityMps = 0;
  let mainDeployAltActual = mainDeployed ? altitude : config.main.deployAltitudeAglMeters;

  const samples: DescentSample[] = [
    {
      timeSec: 0,
      altitudeAglMeters: altitude,
      verticalVelocityMps: 0,
      downrangeMeters: 0,
      dynamicPressurePa: 0,
      phase: 'apogee',
    },
  ];

  const maxSimTimeSec = 600;
  while (altitude > 0 && elapsed < maxSimTimeSec) {
    if (!mainDeployed && altitude <= config.main.deployAltitudeAglMeters) {
      mainDeployed = true;
      drogueDurationSec = elapsed;
      mainDeployVelocityMps = Math.abs(velocity);
      mainDeployAltActual = altitude;
    }

    const cdA = mainDeployed ? mainCdA : drogueCdA;

    const k1v = verticalAcceleration(altitude, velocity, params.dryMassKg, cdA);
    const k1h = velocity;

    const k2v = verticalAcceleration(
      altitude + 0.5 * dt * k1h,
      velocity + 0.5 * dt * k1v,
      params.dryMassKg,
      cdA
    );
    const k2h = velocity + 0.5 * dt * k1v;

    const k3v = verticalAcceleration(
      altitude + 0.5 * dt * k2h,
      velocity + 0.5 * dt * k2v,
      params.dryMassKg,
      cdA
    );
    const k3h = velocity + 0.5 * dt * k2v;

    const k4v = verticalAcceleration(
      altitude + dt * k3h,
      velocity + dt * k3v,
      params.dryMassKg,
      cdA
    );
    const k4h = velocity + dt * k3v;

    const nextAltitude = altitude + (dt / 6) * (k1h + 2 * k2h + 2 * k3h + k4h);
    const nextVelocity = velocity + (dt / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);

    // Linearly interpolate exact ground impact fraction if this step crosses 0m AGL
    let stepFraction = 1.0;
    if (nextAltitude <= 0 && altitude > 0 && nextAltitude < altitude) {
      stepFraction = altitude / (altitude - nextAltitude);
    }

    elapsed += dt * stepFraction;
    downrange += windSpeedMps * dt * stepFraction;
    altitude = Math.max(0, nextAltitude);
    velocity =
      stepFraction < 1.0
        ? velocity + (nextVelocity - velocity) * stepFraction
        : nextVelocity;

    const rho = getAirDensityKgM3(altitude);
    const q = 0.5 * rho * velocity * velocity;
    const phase: DescentSample['phase'] =
      altitude <= 0 ? 'landed' : mainDeployed ? 'main_descent' : 'drogue_descent';

    samples.push({
      timeSec: Number(elapsed.toFixed(4)),
      altitudeAglMeters: Number(altitude.toFixed(4)),
      verticalVelocityMps: Number(velocity.toFixed(4)),
      downrangeMeters: Number(downrange.toFixed(4)),
      dynamicPressurePa: Number(q.toFixed(4)),
      phase,
    });
  }

  if (!mainDeployed) {
    drogueDurationSec = elapsed;
    mainDeployVelocityMps = Math.abs(velocity);
  }

  const mainDurationSec = Math.max(0, elapsed - drogueDurationSec);
  const touchdownSpeed = Math.abs(velocity);
  const touchdownKE = 0.5 * params.dryMassKg * touchdownSpeed * touchdownSpeed;
  const totalFlightTimeSec = ascentTimeSec + elapsed;
  // ARC 2027 standard competition duration window: 41–44 seconds
  const arcFlightWindowCompliant =
    totalFlightTimeSec >= 41.0 && totalFlightTimeSec <= 44.0;

  return {
    profileId: config.profileId,
    descentDurationSec: Number(elapsed.toFixed(3)),
    totalFlightTimeSec: Number(totalFlightTimeSec.toFixed(3)),
    drogueDurationSec: Number(drogueDurationSec.toFixed(3)),
    mainDurationSec: Number(mainDurationSec.toFixed(3)),
    mainDeployAltitudeMeters: Number(mainDeployAltActual.toFixed(2)),
    mainDeployVelocityMps: Number(mainDeployVelocityMps.toFixed(3)),
    touchdownVelocityMps: Number(touchdownSpeed.toFixed(3)),
    touchdownKineticEnergyJ: Number(touchdownKE.toFixed(3)),
    downrangeDriftMeters: Number(downrange.toFixed(2)),
    arcFlightWindowCompliant,
    samples,
  };
}
