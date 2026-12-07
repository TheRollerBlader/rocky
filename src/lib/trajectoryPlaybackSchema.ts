/**
 * TypeScript contracts and interpolation scaffolding for 3D rocket trajectory
 * playback and flight-phase timeline scrubbing in Three.js (`rocket-scene.ts`).
 *
 * Bridges numerical outputs from `DualDeploymentSimResult` and `FlightSimulationSummary`
 * into deterministic 3D world-space keyframes and phase annotations.
 */

import type { DualDeploymentSimResult } from './dualDeploymentSimulator';
import type { FlightPhase } from './physicsTypes';

export type ReplayCameraPreset = 'launch_pad' | 'chase' | 'apogee_overview' | 'landing_zone';

export interface TrajectoryVec3 {
  readonly xMeters: number;
  readonly yMeters: number;
  readonly zMeters: number;
}

export interface TrajectoryKeyframe3D {
  readonly timeSec: number;
  readonly position: TrajectoryVec3;
  readonly verticalVelocityMps: number;
  readonly dynamicPressurePa: number;
  readonly phase: FlightPhase;
}

export interface FlightPhaseMarker {
  readonly phase: FlightPhase;
  readonly startSec: number;
  readonly endSec: number;
  readonly peakAltitudeMeters: number;
}

export interface FlightReplayTrack {
  readonly trackId: string;
  readonly apogeeMeters: number;
  readonly totalDurationSec: number;
  readonly downrangeDriftMeters: number;
  readonly defaultCamera: ReplayCameraPreset;
  readonly keyframes: readonly TrajectoryKeyframe3D[];
  readonly phaseMarkers: readonly FlightPhaseMarker[];
}

export interface SampledReplayFrame {
  readonly timeSec: number;
  readonly position: TrajectoryVec3;
  readonly verticalVelocityMps: number;
  readonly dynamicPressurePa: number;
  readonly phase: FlightPhase;
  readonly normalizedProgress: number;
}

function isFiniteVec3(vec: unknown): vec is TrajectoryVec3 {
  if (!vec || typeof vec !== 'object') return false;
  const v = vec as Record<string, unknown>;
  return (
    typeof v.xMeters === 'number' &&
    Number.isFinite(v.xMeters) &&
    typeof v.yMeters === 'number' &&
    Number.isFinite(v.yMeters) &&
    typeof v.zMeters === 'number' &&
    Number.isFinite(v.zMeters)
  );
}

/**
 * Runtime type guard verifying structural integrity of a FlightReplayTrack payload.
 */
export function isFlightReplayTrack(val: unknown): val is FlightReplayTrack {
  if (!val || typeof val !== 'object') return false;
  const t = val as Record<string, unknown>;

  if (typeof t.trackId !== 'string' || t.trackId.trim().length === 0) return false;
  if (typeof t.apogeeMeters !== 'number' || !Number.isFinite(t.apogeeMeters) || t.apogeeMeters < 0) {
    return false;
  }
  if (
    typeof t.totalDurationSec !== 'number' ||
    !Number.isFinite(t.totalDurationSec) ||
    t.totalDurationSec < 0
  ) {
    return false;
  }
  if (!Array.isArray(t.keyframes) || t.keyframes.length === 0) return false;

  for (let i = 0; i < t.keyframes.length; i++) {
    const kf = t.keyframes[i] as Record<string, unknown>;
    if (!kf || typeof kf.timeSec !== 'number' || !Number.isFinite(kf.timeSec)) return false;
    if (!isFiniteVec3(kf.position)) return false;
    if (i > 0) {
      const prev = t.keyframes[i - 1] as Record<string, unknown>;
      if (kf.timeSec < (prev.timeSec as number)) return false;
    }
  }

  return Array.isArray(t.phaseMarkers);
}

/**
 * Converts a DualDeploymentSimResult into a 3D FlightReplayTrack with contiguous
 * phase markers for Three.js trajectory rendering and timeline scrubbing.
 */
export function buildFlightReplayTrack(
  simResult: DualDeploymentSimResult,
  options: { readonly trackId?: string; readonly crosswindAzimuthRad?: number } = {}
): FlightReplayTrack {
  const azimuth = options.crosswindAzimuthRad ?? 0;
  const cosAz = Math.cos(azimuth);
  const sinAz = Math.sin(azimuth);

  const keyframes: TrajectoryKeyframe3D[] = simResult.samples.map((sample) => ({
    timeSec: sample.timeSec,
    position: {
      xMeters: sample.downrangeMeters * cosAz,
      yMeters: Math.max(0, sample.altitudeAglMeters),
      zMeters: sample.downrangeMeters * sinAz,
    },
    verticalVelocityMps: sample.verticalVelocityMps,
    dynamicPressurePa: sample.dynamicPressurePa,
    phase: sample.phase,
  }));

  const phaseMarkers: FlightPhaseMarker[] = [];
  for (const kf of keyframes) {
    const last = phaseMarkers[phaseMarkers.length - 1];
    if (!last || last.phase !== kf.phase) {
      phaseMarkers.push({
        phase: kf.phase,
        startSec: kf.timeSec,
        endSec: kf.timeSec,
        peakAltitudeMeters: kf.position.yMeters,
      });
    } else {
      phaseMarkers[phaseMarkers.length - 1] = {
        ...last,
        endSec: kf.timeSec,
        peakAltitudeMeters: Math.max(last.peakAltitudeMeters, kf.position.yMeters),
      };
    }
  }

  const peakAlt = keyframes.reduce((max, kf) => Math.max(max, kf.position.yMeters), 0);
  const startTime = keyframes[0]?.timeSec ?? 0;
  const endTime = keyframes[keyframes.length - 1]?.timeSec ?? 0;

  return {
    trackId: options.trackId ?? simResult.profileId,
    apogeeMeters: peakAlt,
    totalDurationSec: Math.max(0, endTime - startTime),
    downrangeDriftMeters: simResult.downrangeDriftMeters,
    defaultCamera: 'apogee_overview',
    keyframes,
    phaseMarkers,
  };
}

/**
 * Linearly interpolates a FlightReplayTrack at an arbitrary timestamp in seconds.
 */
export function sampleReplayFrameAtTime(
  track: FlightReplayTrack,
  timeSec: number
): SampledReplayFrame | null {
  if (track.keyframes.length === 0 || !Number.isFinite(timeSec)) {
    return null;
  }

  const first = track.keyframes[0];
  const last = track.keyframes[track.keyframes.length - 1];
  const span = last.timeSec - first.timeSec;

  if (timeSec <= first.timeSec || track.keyframes.length === 1) {
    return {
      timeSec: first.timeSec,
      position: first.position,
      verticalVelocityMps: first.verticalVelocityMps,
      dynamicPressurePa: first.dynamicPressurePa,
      phase: first.phase,
      normalizedProgress: 0,
    };
  }

  if (timeSec >= last.timeSec) {
    return {
      timeSec: last.timeSec,
      position: last.position,
      verticalVelocityMps: last.verticalVelocityMps,
      dynamicPressurePa: last.dynamicPressurePa,
      phase: last.phase,
      normalizedProgress: 1,
    };
  }

  for (let i = 0; i < track.keyframes.length - 1; i++) {
    const a = track.keyframes[i];
    const b = track.keyframes[i + 1];
    if (timeSec >= a.timeSec && timeSec <= b.timeSec) {
      const dt = b.timeSec - a.timeSec;
      const alpha = dt > 0 ? (timeSec - a.timeSec) / dt : 0;
      return {
        timeSec,
        position: {
          xMeters: a.position.xMeters + (b.position.xMeters - a.position.xMeters) * alpha,
          yMeters: a.position.yMeters + (b.position.yMeters - a.position.yMeters) * alpha,
          zMeters: a.position.zMeters + (b.position.zMeters - a.position.zMeters) * alpha,
        },
        verticalVelocityMps:
          a.verticalVelocityMps + (b.verticalVelocityMps - a.verticalVelocityMps) * alpha,
        dynamicPressurePa:
          a.dynamicPressurePa + (b.dynamicPressurePa - a.dynamicPressurePa) * alpha,
        phase: alpha < 0.5 ? a.phase : b.phase,
        normalizedProgress: span > 0 ? (timeSec - first.timeSec) / span : 0,
      };
    }
  }

  return null;
}
