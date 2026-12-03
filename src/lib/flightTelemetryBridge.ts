import type { TelemetryFrame } from './altimeterSerialIngest';
import {
  simulateDualDeploymentDescent,
  type DualDeploymentSimResult,
} from './dualDeploymentSimulator';
import {
  ARC_DUAL_DEPLOY_PRESET,
  type DualDeploymentConfig,
} from './recoveryConfigSchema';

export interface FlightDeploymentEvents {
  readonly apogeeAltitudeM: number;
  readonly apogeeTimeS: number;
  readonly mainDeployAltitudeM: number | null;
  readonly mainDeployTimeS: number | null;
  readonly touchdownTimeS: number | null;
  readonly touchdownVelocityMps: number | null;
  readonly sampleCount: number;
}

export interface FlightVsSimulationComparison {
  readonly events: FlightDeploymentEvents;
  readonly simulated: DualDeploymentSimResult;
  readonly apogeeDeltaMeters: number;
  readonly mainDeployDeltaMeters: number | null;
  readonly touchdownVelocityDeltaMps: number | null;
  readonly flightTimeDeltaSec: number | null;
}

const CSV_HEADER =
  'timestampS,pressureHpa,altitudeM,verticalVelocityMps,verticalAccelG,batteryVoltageV,temperatureC,phase';

/**
 * Extracts apogee, main-deployment, and touchdown events from streamed or logged
 * altimeter TelemetryFrame records.
 */
export function extractDeploymentEvents(
  frames: readonly TelemetryFrame[]
): FlightDeploymentEvents {
  if (frames.length === 0) {
    throw new Error('Cannot extract deployment events from empty telemetry stream');
  }

  let apogeeFrame = frames[0];
  for (const frame of frames) {
    if (frame.altitudeM > apogeeFrame.altitudeM) {
      apogeeFrame = frame;
    }
  }

  let mainDeployFrame: TelemetryFrame | null = null;
  let landedFrame: TelemetryFrame | null = null;

  for (const frame of frames) {
    if (frame.timestampS < apogeeFrame.timestampS) continue;
    if (mainDeployFrame === null && frame.phase === 'MAIN_DESCENT') {
      mainDeployFrame = frame;
    }
    if (landedFrame === null && frame.phase === 'LANDED') {
      landedFrame = frame;
    }
  }

  return {
    apogeeAltitudeM: apogeeFrame.altitudeM,
    apogeeTimeS: apogeeFrame.timestampS,
    mainDeployAltitudeM: mainDeployFrame ? mainDeployFrame.altitudeM : null,
    mainDeployTimeS: mainDeployFrame ? mainDeployFrame.timestampS : null,
    touchdownTimeS: landedFrame ? landedFrame.timestampS : null,
    touchdownVelocityMps: landedFrame ? landedFrame.verticalVelocityMps : null,
    sampleCount: frames.length,
  };
}

/**
 * Compares recorded altimeter telemetry against the RK4 DualDeploymentSimulator
 * seeded from the flight's actual apogee and ascent duration.
 */
export function compareFlightToSimulation(
  frames: readonly TelemetryFrame[],
  dryMassKg: number,
  config: DualDeploymentConfig = ARC_DUAL_DEPLOY_PRESET,
  windSpeedMps = 0
): FlightVsSimulationComparison {
  const events = extractDeploymentEvents(frames);
  const simulated = simulateDualDeploymentDescent({
    dryMassKg,
    windSpeedMps,
    ascentTimeSec: Math.max(0, events.apogeeTimeS),
    initialAltitudeAglMeters: Math.max(1, events.apogeeAltitudeM),
    config,
  });

  const apogeeDeltaMeters = Number(
    (events.apogeeAltitudeM - config.targetApogeeMeters).toFixed(2)
  );
  const mainDeployDeltaMeters =
    events.mainDeployAltitudeM !== null
      ? Number(
          (events.mainDeployAltitudeM - simulated.mainDeployAltitudeMeters).toFixed(2)
        )
      : null;
  const touchdownVelocityDeltaMps =
    events.touchdownVelocityMps !== null
      ? Number(
          (
            Math.abs(events.touchdownVelocityMps) -
            Math.abs(simulated.touchdownVelocityMps)
          ).toFixed(2)
        )
      : null;
  const flightTimeDeltaSec =
    events.touchdownTimeS !== null
      ? Number((events.touchdownTimeS - simulated.totalFlightTimeSec).toFixed(2))
      : null;

  return {
    events,
    simulated,
    apogeeDeltaMeters,
    mainDeployDeltaMeters,
    touchdownVelocityDeltaMps,
    flightTimeDeltaSec,
  };
}

/**
 * Serializes TelemetryFrame arrays to portable CSV for flight log export.
 */
export function exportTelemetryCsv(frames: readonly TelemetryFrame[]): string {
  const rows = frames.map((f) =>
    [
      f.timestampS,
      f.pressureHpa,
      f.altitudeM,
      f.verticalVelocityMps,
      f.verticalAccelG,
      f.batteryVoltageV,
      f.temperatureC,
      f.phase,
    ].join(',')
  );
  return [CSV_HEADER, ...rows].join('\n');
}

/**
 * Parses CSV flight logs back into typed TelemetryFrame structures.
 */
export function parseTelemetryCsv(csvText: string): TelemetryFrame[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('timestampS,'));

  const parsed: TelemetryFrame[] = [];
  for (const line of lines) {
    const cols = line.split(',');
    if (cols.length < 8) continue;

    const timestampS = Number(cols[0]);
    const pressureHpa = Number(cols[1]);
    const altitudeM = Number(cols[2]);
    const verticalVelocityMps = Number(cols[3]);
    const verticalAccelG = Number(cols[4]);
    const batteryVoltageV = Number(cols[5]);
    const temperatureC = Number(cols[6]);
    const phase = cols[7] as TelemetryFrame['phase'];

    if (
      [
        timestampS,
        pressureHpa,
        altitudeM,
        verticalVelocityMps,
        verticalAccelG,
        batteryVoltageV,
        temperatureC,
      ].some((v) => !Number.isFinite(v))
    ) {
      continue;
    }

    parsed.push({
      timestampS,
      pressureHpa,
      altitudeM,
      verticalVelocityMps,
      verticalAccelG,
      batteryVoltageV,
      temperatureC,
      phase,
      rawSentence: line,
    });
  }

  return parsed;
}
