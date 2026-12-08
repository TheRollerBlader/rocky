/**
 * Core 3D trajectory kinematics, rocket attitude orientation, arc-length integration,
 * and Three.js camera framing math built on top of `trajectoryPlaybackSchema.ts`.
 */

import {
  sampleReplayFrameAtTime,
  type FlightReplayTrack,
  type ReplayCameraPreset,
  type TrajectoryVec3,
} from './trajectoryPlaybackSchema';

export interface RocketAttitudeAngles {
  readonly pitchRad: number;
  readonly yawRad: number;
  readonly speedMps: number;
}

export interface ReplayCameraPose {
  readonly eye: TrajectoryVec3;
  readonly target: TrajectoryVec3;
}

const DEFAULT_UP_TANGENT: TrajectoryVec3 = { xMeters: 0, yMeters: 1, zMeters: 0 };

function vecSub(a: TrajectoryVec3, b: TrajectoryVec3): TrajectoryVec3 {
  return {
    xMeters: a.xMeters - b.xMeters,
    yMeters: a.yMeters - b.yMeters,
    zMeters: a.zMeters - b.zMeters,
  };
}

function vecMagnitude(v: TrajectoryVec3): number {
  return Math.hypot(v.xMeters, v.yMeters, v.zMeters);
}

function normalizeVec3(v: TrajectoryVec3, fallback: TrajectoryVec3 = DEFAULT_UP_TANGENT): TrajectoryVec3 {
  const mag = vecMagnitude(v);
  if (!Number.isFinite(mag) || mag < 1e-6) {
    return fallback;
  }
  return {
    xMeters: v.xMeters / mag,
    yMeters: v.yMeters / mag,
    zMeters: v.zMeters / mag,
  };
}

/**
 * Computes total 3D Euclidean arc length along the flight trajectory in meters.
 */
export function computeTrajectoryArcLengthMeters(track: FlightReplayTrack): number {
  if (track.keyframes.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < track.keyframes.length; i++) {
    total += vecMagnitude(vecSub(track.keyframes[i].position, track.keyframes[i - 1].position));
  }
  return total;
}

/**
 * Estimates normalized 3D velocity direction and speed (m/s) at timeSec via central difference.
 */
export function computeReplayVelocityAndTangent(
  track: FlightReplayTrack,
  timeSec: number,
  windowSec = 0.05
): { readonly tangent: TrajectoryVec3; readonly speedMps: number } {
  if (track.keyframes.length < 2 || !Number.isFinite(timeSec)) {
    return { tangent: DEFAULT_UP_TANGENT, speedMps: 0 };
  }

  const firstTime = track.keyframes[0].timeSec;
  const lastTime = track.keyframes[track.keyframes.length - 1].timeSec;
  const half = Math.max(1e-3, Math.abs(windowSec));

  const t0 = Math.max(firstTime, timeSec - half);
  const t1 = Math.min(lastTime, timeSec + half);
  const dt = t1 - t0;

  if (dt <= 1e-6) {
    return { tangent: DEFAULT_UP_TANGENT, speedMps: 0 };
  }

  const f0 = sampleReplayFrameAtTime(track, t0);
  const f1 = sampleReplayFrameAtTime(track, t1);
  if (!f0 || !f1) {
    return { tangent: DEFAULT_UP_TANGENT, speedMps: 0 };
  }

  const delta = vecSub(f1.position, f0.position);
  const dist = vecMagnitude(delta);
  const speedMps = dist / dt;
  return {
    tangent: normalizeVec3(delta),
    speedMps,
  };
}

/**
 * Computes rocket pitch & yaw orientation angles (radians) for a +Y-up Three.js rocket mesh.
 * During parachute descent phases, the airframe settles nose-up under the harness.
 */
export function computeRocketAttitudeAtTime(
  track: FlightReplayTrack,
  timeSec: number
): RocketAttitudeAngles {
  const frame = sampleReplayFrameAtTime(track, timeSec);
  if (!frame) {
    return { pitchRad: 0, yawRad: 0, speedMps: 0 };
  }

  const { tangent, speedMps } = computeReplayVelocityAndTangent(track, timeSec);
  const underChute = frame.phase === 'drogue_descent' || frame.phase === 'main_descent' || frame.phase === 'landed';
  if (underChute) {
    // Gentle pendulum sway proportional to horizontal drift tangent
    const horizontalMag = Math.hypot(tangent.xMeters, tangent.zMeters);
    return {
      pitchRad: Math.min(0.2, horizontalMag * 0.15),
      yawRad: Math.atan2(tangent.xMeters, tangent.zMeters),
      speedMps,
    };
  }

  const horizontal = Math.hypot(tangent.xMeters, tangent.zMeters);
  const pitchRad = Math.atan2(horizontal, tangent.yMeters);
  const yawRad = horizontal > 1e-5 ? Math.atan2(tangent.xMeters, tangent.zMeters) : 0;
  return { pitchRad, yawRad, speedMps };
}

/**
 * Computes camera eye and look-at target vectors in meters for Three.js replay presets.
 */
export function computePlaybackCameraPose(
  track: FlightReplayTrack,
  timeSec: number,
  preset: ReplayCameraPreset
): ReplayCameraPose {
  const frame = sampleReplayFrameAtTime(track, timeSec);
  const pos = frame?.position ?? { xMeters: 0, yMeters: 0, zMeters: 0 };
  const apogeeScale = Math.max(40, track.apogeeMeters);

  if (preset === 'launch_pad') {
    return {
      eye: { xMeters: 18, yMeters: 6, zMeters: 22 },
      target: pos,
    };
  }

  if (preset === 'chase') {
    const { tangent } = computeReplayVelocityAndTangent(track, timeSec);
    return {
      eye: {
        xMeters: pos.xMeters - tangent.xMeters * 16 + 10,
        yMeters: Math.max(2, pos.yMeters - tangent.yMeters * 12 + 4),
        zMeters: pos.zMeters - tangent.zMeters * 16 + 12,
      },
      target: pos,
    };
  }

  if (preset === 'landing_zone') {
    const last = track.keyframes[track.keyframes.length - 1]?.position ?? pos;
    return {
      eye: {
        xMeters: last.xMeters + 25,
        yMeters: 24,
        zMeters: last.zMeters + 25,
      },
      target: last,
    };
  }

  // 'apogee_overview'
  return {
    eye: {
      xMeters: track.downrangeDriftMeters * 0.5 + apogeeScale * 0.65,
      yMeters: apogeeScale * 0.58,
      zMeters: apogeeScale * 0.85,
    },
    target: {
      xMeters: track.downrangeDriftMeters * 0.45,
      yMeters: apogeeScale * 0.45,
      zMeters: 0,
    },
  };
}

/**
 * Downsamples a FlightReplayTrack into at most `maxPoints` 3D vertices while preserving
 * both the launch and landing endpoints for Three.js trajectory ribbon rendering.
 */
export function downsampleReplayPath(
  track: FlightReplayTrack,
  maxPoints: number
): TrajectoryVec3[] {
  const n = track.keyframes.length;
  if (n === 0 || maxPoints <= 0) return [];
  if (n <= maxPoints || maxPoints === 1) {
    return maxPoints === 1
      ? [track.keyframes[0].position]
      : track.keyframes.map((k) => k.position);
  }

  const out: TrajectoryVec3[] = [];
  const step = (n - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = i === maxPoints - 1 ? n - 1 : Math.round(i * step);
    out.push(track.keyframes[idx].position);
  }
  return out;
}
