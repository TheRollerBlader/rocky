"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { simulateDualDeploymentDescent } from "../lib/dualDeploymentSimulator";
import { ARC_DUAL_DEPLOY_PRESET } from "../lib/recoveryConfigSchema";
import {
  computePlaybackCameraPose,
  computeRocketAttitudeAtTime,
  computeTrajectoryArcLengthMeters,
  downsampleReplayPath,
} from "../lib/trajectoryKinematics";
import {
  buildFlightReplayTrack,
  sampleReplayFrameAtTime,
  type ReplayCameraPreset,
  type TrajectoryVec3,
} from "../lib/trajectoryPlaybackSchema";

const CAMERA_PRESETS: ReadonlyArray<{ id: ReplayCameraPreset; label: string }> = [
  { id: "apogee_overview", label: "Apogee Overview" },
  { id: "chase", label: "Chase Cam" },
  { id: "launch_pad", label: "Launch Pad" },
  { id: "landing_zone", label: "Landing Zone" },
];

export interface TrajectoryReplayVisualizerProps {
  dryMassKg?: number;
  ascentTimeSec?: number;
  windSpeedMps?: number;
  crosswindAzimuthRad?: number;
  className?: string;
}

interface ProjectedPoint {
  readonly x: number;
  readonly y: number;
}

function projectToViewport(
  point: TrajectoryVec3,
  eye: TrajectoryVec3,
  target: TrajectoryVec3,
  width: number,
  height: number,
): ProjectedPoint {
  // Build camera basis looking from eye -> target with +Y world up
  const fx = target.xMeters - eye.xMeters;
  const fy = target.yMeters - eye.yMeters;
  const fz = target.zMeters - eye.zMeters;
  const fLen = Math.max(1e-3, Math.hypot(fx, fy, fz));
  const fwd = { x: fx / fLen, y: fy / fLen, z: fz / fLen };

  // Right = normalize(fwd x up)
  const rx = -fwd.z;
  const rz = fwd.x;
  const rLen = Math.hypot(rx, rz);
  const right = rLen > 1e-4 ? { x: rx / rLen, y: 0, z: rz / rLen } : { x: 1, y: 0, z: 0 };

  // CamUp = right x fwd
  const up = {
    x: right.y * fwd.z - right.z * fwd.y,
    y: right.z * fwd.x - right.x * fwd.z,
    z: right.x * fwd.y - right.y * fwd.x,
  };

  const relX = point.xMeters - eye.xMeters;
  const relY = point.yMeters - eye.yMeters;
  const relZ = point.zMeters - eye.zMeters;

  const camX = relX * right.x + relY * right.y + relZ * right.z;
  const camY = relX * up.x + relY * up.y + relZ * up.z;
  const camZ = Math.max(8, relX * fwd.x + relY * fwd.y + relZ * fwd.z);

  const focal = Math.min(width, height) * 0.85;
  return {
    x: width / 2 + (camX / camZ) * focal,
    y: height / 2 - (camY / camZ) * focal,
  };
}

export function TrajectoryReplayVisualizer({
  dryMassKg = 0.58,
  ascentTimeSec = 6.8,
  windSpeedMps = 4.47,
  crosswindAzimuthRad = 0.35,
  className = "",
}: TrajectoryReplayVisualizerProps) {
  const uid = useId().replace(/:/g, "");
  const [cameraPreset, setCameraPreset] = useState<ReplayCameraPreset>("apogee_overview");
  const [rawTimeSec, setTimeSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const track = useMemo(() => {
    const sim = simulateDualDeploymentDescent({
      dryMassKg,
      ascentTimeSec,
      windSpeedMps,
      timeStepSec: 0.1,
      config: ARC_DUAL_DEPLOY_PRESET,
    });
    return buildFlightReplayTrack(sim, {
      trackId: "arc-flight-replay",
      crosswindAzimuthRad,
    });
  }, [dryMassKg, ascentTimeSec, windSpeedMps, crosswindAzimuthRad]);

  const startSec = track.keyframes[0]?.timeSec ?? 0;
  const endSec = track.keyframes[track.keyframes.length - 1]?.timeSec ?? 0;
  const currentTimeSec = Math.min(endSec, Math.max(startSec, rawTimeSec));

  useEffect(() => {
    if (!isPlaying || endSec <= startSec) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.max(0, (now - lastTs) / 1000) * 2.5;
      lastTs = now;
      setTimeSec((prev) => {
        const clampedPrev = Math.min(endSec, Math.max(startSec, prev));
        const next = clampedPrev + dt;
        if (next >= endSec) {
          setIsPlaying(false);
          return endSec;
        }
        return next;
      });
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, startSec, endSec]);

  const sampled = useMemo(
    () => sampleReplayFrameAtTime(track, currentTimeSec),
    [track, currentTimeSec],
  );
  const attitude = useMemo(
    () => computeRocketAttitudeAtTime(track, currentTimeSec),
    [track, currentTimeSec],
  );
  const cameraPose = useMemo(
    () => computePlaybackCameraPose(track, currentTimeSec, cameraPreset),
    [track, currentTimeSec, cameraPreset],
  );
  const arcLengthMeters = useMemo(() => computeTrajectoryArcLengthMeters(track), [track]);
  const ribbonPoints = useMemo(() => downsampleReplayPath(track, 72), [track]);

  const width = 760;
  const height = 340;

  const projectedPath = useMemo(() => {
    if (ribbonPoints.length === 0) return "";
    return ribbonPoints
      .map((pt, idx) => {
        const p = projectToViewport(pt, cameraPose.eye, cameraPose.target, width, height);
        return `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      })
      .join(" ");
  }, [ribbonPoints, cameraPose]);

  const markerProj = sampled
    ? projectToViewport(sampled.position, cameraPose.eye, cameraPose.target, width, height)
    : { x: width / 2, y: height / 2 };

  const attitudeTip = sampled
    ? projectToViewport(
        {
          xMeters: sampled.position.xMeters + Math.sin(attitude.pitchRad) * Math.sin(attitude.yawRad) * 18,
          yMeters: sampled.position.yMeters + Math.cos(attitude.pitchRad) * 18,
          zMeters: sampled.position.zMeters + Math.sin(attitude.pitchRad) * Math.cos(attitude.yawRad) * 18,
        },
        cameraPose.eye,
        cameraPose.target,
        width,
        height,
      )
    : markerProj;

  const groundTarget = sampled
    ? projectToViewport(
        { xMeters: sampled.position.xMeters, yMeters: 0, zMeters: sampled.position.zMeters },
        cameraPose.eye,
        cameraPose.target,
        width,
        height,
      )
    : markerProj;

  return (
    <figure className={`plot ${className}`}>
      <figcaption>
        <strong>3D Trajectory Replay ({sampled?.phase ?? "idle"})</strong>
        <span>
          Alt {sampled ? sampled.position.yMeters.toFixed(1) : "0.0"} m · Speed{" "}
          {attitude.speedMps.toFixed(1)} m/s · Pitch {((attitude.pitchRad * 180) / Math.PI).toFixed(0)}° ·
          Arc {arcLengthMeters.toFixed(0)} m
        </span>
      </figcaption>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Replay camera preset">
          {CAMERA_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setCameraPreset(preset.id)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                cameraPreset === preset.id
                  ? "border-[#0083E0] bg-[#0083E0]/15 text-[#7cc4ff]"
                  : "border-white/15 bg-white/5 text-white/70 hover:text-white"
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!isPlaying && currentTimeSec >= endSec) {
                setTimeSec(startSec);
              }
              setIsPlaying((prev) => !prev);
            }}
            className="rounded-md border border-[#0083E0] bg-[#0083E0]/20 px-3 py-1 text-xs font-medium text-[#7cc4ff]"
          >
            {isPlaying ? "Pause" : "Play Replay"}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setTimeSec(startSec);
            }}
            className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-white/75 hover:text-white"
          >
            Reset
          </button>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="3D rocket trajectory replay projection"
      >
        <defs>
          <linearGradient id={`${uid}-replay-bg`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#081326" />
            <stop offset="100%" stopColor="#040812" />
          </linearGradient>
        </defs>

        <rect width={width} height={height} rx={10} fill={`url(#${uid}-replay-bg)`} />

        {projectedPath ? (
          <path
            d={projectedPath}
            fill="none"
            stroke="#4aa6f0"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.88"
          />
        ) : null}

        <line
          x1={markerProj.x.toFixed(1)}
          y1={markerProj.y.toFixed(1)}
          x2={groundTarget.x.toFixed(1)}
          y2={groundTarget.y.toFixed(1)}
          stroke="#64748b"
          strokeDasharray="3 3"
          strokeWidth="1.2"
        />
        <line
          x1={markerProj.x.toFixed(1)}
          y1={markerProj.y.toFixed(1)}
          x2={attitudeTip.x.toFixed(1)}
          y2={attitudeTip.y.toFixed(1)}
          stroke="#f59e0b"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx={markerProj.x.toFixed(1)} cy={markerProj.y.toFixed(1)} r="5.5" fill="#22d3ee" />
        <circle cx={groundTarget.x.toFixed(1)} cy={groundTarget.y.toFixed(1)} r="3" fill="#94a3b8" />
      </svg>

      <div className="mt-3 flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs text-white/70">
          <span>Replay Scrubber</span>
          <span>
            t = {currentTimeSec.toFixed(1)} s / {endSec.toFixed(1)} s
          </span>
        </div>
        <input
          type="range"
          aria-label="3D trajectory replay time scrubber"
          min={startSec}
          max={Math.max(startSec + 0.1, endSec)}
          step={0.1}
          value={currentTimeSec}
          onChange={(e) => {
            setIsPlaying(false);
            setTimeSec(Number(e.target.value));
          }}
          className="w-full accent-[#0083E0]"
        />
        <div className="flex flex-wrap gap-1.5">
          {track.phaseMarkers.map((marker) => (
            <button
              key={`${marker.phase}-${marker.startSec}`}
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setTimeSec(marker.startSec);
              }}
              className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-white/75 hover:text-white"
            >
              {marker.phase} ({marker.startSec.toFixed(1)}s)
            </button>
          ))}
        </div>
      </div>
    </figure>
  );
}
