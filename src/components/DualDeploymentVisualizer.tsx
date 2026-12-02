"use client";

import { useId, useMemo, useState } from "react";
import { simulateDualDeploymentDescent } from "../lib/dualDeploymentSimulator";
import { ARC_DUAL_DEPLOY_PRESET } from "../lib/recoveryConfigSchema";

const WIND_PRESETS = [
  { label: "Calm (0 mph)", windSpeedMps: 0 },
  { label: "10 mph", windSpeedMps: 4.47 },
  { label: "20 mph", windSpeedMps: 8.94 },
] as const;

export interface DualDeploymentVisualizerProps {
  dryMassKg?: number;
  ascentTimeSec?: number;
  className?: string;
}

export function DualDeploymentVisualizer({
  dryMassKg = 0.58,
  ascentTimeSec = 6.8,
  className = "",
}: DualDeploymentVisualizerProps) {
  const uid = useId().replace(/:/g, "");
  const [selectedWindIdx, setSelectedWindIdx] = useState<number>(1);
  const activeWind = WIND_PRESETS[selectedWindIdx] ?? WIND_PRESETS[0];

  const sim = useMemo(
    () =>
      simulateDualDeploymentDescent({
        dryMassKg,
        ascentTimeSec,
        windSpeedMps: activeWind.windSpeedMps,
        timeStepSec: 0.1,
        config: ARC_DUAL_DEPLOY_PRESET,
      }),
    [dryMassKg, ascentTimeSec, activeWind.windSpeedMps],
  );

  const width = 760;
  const height = 340;
  const pad = { left: 58, right: 24, top: 24, bottom: 44 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const maxTime = Math.max(1, sim.descentDurationSec);
  const maxAlt = Math.max(50, Math.ceil((ARC_DUAL_DEPLOY_PRESET.targetApogeeMeters * 1.08) / 25) * 25);

  const xAt = (t: number) => pad.left + (t / maxTime) * innerW;
  const yAt = (alt: number) => pad.top + (1 - alt / maxAlt) * innerH;

  const drogueSamples = sim.samples.filter(
    (s) => s.phase === "apogee" || s.phase === "drogue_descent",
  );
  const mainSamples = sim.samples.filter(
    (s) => s.phase === "main_descent" || s.phase === "landed",
  );

  const firstMain = mainSamples[0];
  const droguePathPoints =
    firstMain && drogueSamples.length > 0 ? [...drogueSamples, firstMain] : drogueSamples;

  const droguePath = droguePathPoints
    .map((s, idx) => `${idx === 0 ? "M" : "L"} ${xAt(s.timeSec).toFixed(2)} ${yAt(s.altitudeAglMeters).toFixed(2)}`)
    .join(" ");

  const mainPath = mainSamples
    .map((s, idx) => `${idx === 0 ? "M" : "L"} ${xAt(s.timeSec).toFixed(2)} ${yAt(s.altitudeAglMeters).toFixed(2)}`)
    .join(" ");

  const fullPath = sim.samples
    .map((s, idx) => `${idx === 0 ? "M" : "L"} ${xAt(s.timeSec).toFixed(2)} ${yAt(s.altitudeAglMeters).toFixed(2)}`)
    .join(" ");

  const areaPath =
    sim.samples.length > 0
      ? `${fullPath} L ${xAt(sim.samples[sim.samples.length - 1].timeSec).toFixed(2)} ${(pad.top + innerH).toFixed(2)} L ${xAt(0).toFixed(2)} ${(pad.top + innerH).toFixed(2)} Z`
      : "";

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(maxAlt * f));
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Number((maxTime * f).toFixed(1)));
  const deployY = yAt(sim.mainDeployAltitudeMeters);

  return (
    <figure className={`plot ${className}`}>
      <figcaption>
        <strong>
          Dual-Deployment Recovery Profile ({sim.arcFlightWindowCompliant ? "ARC Window OK" : "Window Drift"})
        </strong>
        <span>
          Flight {sim.totalFlightTimeSec.toFixed(1)} s · Touchdown {sim.touchdownVelocityMps.toFixed(1)} m/s
          ({sim.touchdownKineticEnergyJ.toFixed(1)} J) · Drift {sim.downrangeDriftMeters.toFixed(1)} m
        </span>
      </figcaption>

      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Select descent wind preset">
        {WIND_PRESETS.map((preset, idx) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => setSelectedWindIdx(idx)}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              selectedWindIdx === idx
                ? "border-[#0083E0] bg-[#0083E0]/15 text-[#7cc4ff]"
                : "border-white/15 bg-white/5 text-white/70 hover:text-white"
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Dual deployment altitude versus descent time"
      >
        <defs>
          <linearGradient id={`${uid}-descent-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4aa6f0" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#22c55e" stopOpacity="0.03" />
          </linearGradient>
        </defs>

        {yTicks.map((tick) => (
          <g key={tick}>
            <line
              className="plot-rule"
              x1={pad.left}
              x2={pad.left + innerW}
              y1={yAt(tick)}
              y2={yAt(tick)}
            />
            <text className="plot-tick" x={pad.left - 10} y={yAt(tick) + 4} textAnchor="end">
              {tick} m
            </text>
          </g>
        ))}

        {xTicks.map((tick) => (
          <g key={tick}>
            <line
              className="plot-rule plot-rule-faint"
              x1={xAt(tick)}
              x2={xAt(tick)}
              y1={pad.top}
              y2={pad.top + innerH}
            />
            <text className="plot-tick" x={xAt(tick)} y={pad.top + innerH + 20} textAnchor="middle">
              {tick.toFixed(1)}s
            </text>
          </g>
        ))}

        <line
          className="plot-guide"
          x1={pad.left}
          x2={pad.left + innerW}
          y1={deployY}
          y2={deployY}
        />
        <text
          className="plot-band-label"
          x={pad.left + innerW - 6}
          y={deployY - 6}
          textAnchor="end"
        >
          Main deploy {sim.mainDeployAltitudeMeters.toFixed(0)} m ({sim.mainDeployVelocityMps.toFixed(1)} m/s)
        </text>

        {areaPath ? <path d={areaPath} fill={`url(#${uid}-descent-fill)`} /> : null}
        {droguePath ? (
          <path d={droguePath} fill="none" stroke="#4aa6f0" strokeWidth={2.5} />
        ) : null}
        {mainPath ? (
          <path d={mainPath} fill="none" stroke="#22c55e" strokeWidth={2.5} />
        ) : null}

        {firstMain ? (
          <circle
            cx={xAt(firstMain.timeSec)}
            cy={yAt(firstMain.altitudeAglMeters)}
            r={4.5}
            fill="#ffffff"
            stroke="#22c55e"
            strokeWidth={2}
          />
        ) : null}
      </svg>
    </figure>
  );
}
