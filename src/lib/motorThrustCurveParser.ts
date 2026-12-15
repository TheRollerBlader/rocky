/**
 * RASP (.eng) and RockSim (.rse) Motor Thrust Curve Parsers & Interpolators.
 *
 * Parses standard NAR/Tripoli solid rocket motor thrust files into validated
 * RocketMotorCurveSpec contracts and provides uniform-dt resampling and
 * piecewise-linear thrust lookup for RK4 flight dynamics integration.
 */

import {
  isRocketMotorCurveSpec,
  type RocketMotorCurveSpec,
  type ThrustSamplePoint,
} from './motorThrustCurveSchema';

function parseDelaysList(rawDelays: string): number[] {
  const cleaned = rawDelays.trim();
  if (!cleaned || cleaned.toUpperCase() === 'P') {
    return [0];
  }
  const tokens = cleaned.split(/[-,\s]+/).filter(Boolean);
  const delays: number[] = [];
  for (const token of tokens) {
    if (token.toUpperCase() === 'P') {
      delays.push(0);
      continue;
    }
    const parsed = Number(token);
    if (Number.isFinite(parsed) && parsed >= 0) {
      delays.push(parsed);
    }
  }
  return delays.length > 0 ? delays : [0];
}

function normalizeSampleStart(samples: ThrustSamplePoint[]): ThrustSamplePoint[] {
  if (samples.length === 0) return [];
  const sorted = [...samples].sort((a, b) => a.timeSec - b.timeSec);
  // Deduplicate identical timestamps by keeping the later non-zero thrust point.
  const deduped: ThrustSamplePoint[] = [];
  for (const pt of sorted) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(prev.timeSec - pt.timeSec) < 1e-9) {
      deduped[deduped.length - 1] = pt;
    } else {
      deduped.push(pt);
    }
  }
  if (deduped[0].timeSec > 0) {
    deduped.unshift({ timeSec: 0, thrustNewtons: 0 });
  }
  return deduped;
}

/**
 * Parses a standard RASP `.eng` motor thrust curve file into a validated RocketMotorCurveSpec.
 */
export function parseRaspEngMotor(
  rawEngText: string,
  motorId?: string
): RocketMotorCurveSpec {
  const lines = rawEngText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith(';'));

  if (lines.length < 3) {
    throw new Error('RASP .eng payload must contain a header line and at least 2 thrust points.');
  }

  const headerParts = lines[0].split(/\s+/);
  if (headerParts.length < 7) {
    throw new Error(
      `Invalid RASP .eng header "${lines[0]}": expected 7 fields (designation dia len delays propWt totalWt mfg).`
    );
  }

  const [designation, diaStr, lenStr, delaysStr, propKgStr, totalKgStr, ...mfgParts] = headerParts;
  const manufacturer = mfgParts.join(' ');
  const diameterMm = Number(diaStr);
  const lengthMm = Number(lenStr);
  const propellantMassKg = Number(propKgStr);
  const totalMassKg = Number(totalKgStr);

  const rawSamples: ThrustSamplePoint[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const parts = lines[i].split(/\s+/);
    if (parts.length < 2) continue;
    const timeSec = Number(parts[0]);
    const thrustNewtons = Number(parts[1]);
    if (!Number.isFinite(timeSec) || !Number.isFinite(thrustNewtons)) {
      throw new Error(`Invalid thrust data row "${lines[i]}" in RASP .eng payload.`);
    }
    rawSamples.push({ timeSec, thrustNewtons });
  }

  const spec: RocketMotorCurveSpec = {
    motorId: (motorId ?? `${manufacturer}-${designation}`).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    manufacturer,
    designation,
    format: 'rasp_eng',
    diameterMm,
    lengthMm,
    propellantMassKg,
    totalMassKg,
    delaysSec: parseDelaysList(delaysStr),
    samples: normalizeSampleStart(rawSamples),
  };

  if (!isRocketMotorCurveSpec(spec)) {
    throw new Error(`Parsed RASP .eng motor "${designation}" failed RocketMotorCurveSpec validation.`);
  }

  return spec;
}

function readXmlAttr(tagAttributes: string, attrName: string): string | undefined {
  const regex = new RegExp(`${attrName}\\s*=\\s*["']([^"']*)["']`, 'i');
  const match = tagAttributes.match(regex);
  return match ? match[1].trim() : undefined;
}

/**
 * Parses a RockSim `.rse` XML motor definition (with `<motor ...>` and `<eng-data .../>` tags).
 * Note: RockSim `.rse` stores `propWt` and `initWt` in grams, which are converted to kg.
 */
export function parseRockSimRseMotor(
  rawRseXml: string,
  motorId?: string
): RocketMotorCurveSpec {
  const motorTagMatch = rawRseXml.match(/<motor\b([^>]*)>/i);
  if (!motorTagMatch) {
    throw new Error('Missing <motor ...> element in RockSim .rse XML payload.');
  }

  const attrs = motorTagMatch[1];
  const manufacturer = readXmlAttr(attrs, 'mfg') ?? '';
  const designation = readXmlAttr(attrs, 'code') ?? '';
  const diameterMm = Number(readXmlAttr(attrs, 'dia'));
  const lengthMm = Number(readXmlAttr(attrs, 'len'));
  const propGrams = Number(readXmlAttr(attrs, 'propWt'));
  const initGrams = Number(readXmlAttr(attrs, 'initWt'));
  const delaysStr = readXmlAttr(attrs, 'delays') ?? '0';

  const dataRegex = /<eng-data\b([^>]*)\/?>/gi;
  const rawSamples: ThrustSamplePoint[] = [];
  let match: RegExpExecArray | null = dataRegex.exec(rawRseXml);
  while (match !== null) {
    const pointAttrs = match[1];
    const timeSec = Number(readXmlAttr(pointAttrs, 't'));
    const thrustNewtons = Number(readXmlAttr(pointAttrs, 'f'));
    if (Number.isFinite(timeSec) && Number.isFinite(thrustNewtons)) {
      rawSamples.push({ timeSec, thrustNewtons });
    }
    match = dataRegex.exec(rawRseXml);
  }

  const spec: RocketMotorCurveSpec = {
    motorId: (motorId ?? `${manufacturer}-${designation}`).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    manufacturer,
    designation,
    format: 'rocksim_rse',
    diameterMm,
    lengthMm,
    propellantMassKg: propGrams / 1000,
    totalMassKg: initGrams / 1000,
    delaysSec: parseDelaysList(delaysStr),
    samples: normalizeSampleStart(rawSamples),
  };

  if (!isRocketMotorCurveSpec(spec)) {
    throw new Error(`Parsed RockSim .rse motor "${designation}" failed RocketMotorCurveSpec validation.`);
  }

  return spec;
}

/**
 * Evaluates motor thrust in Newtons at an arbitrary time via piecewise linear interpolation.
 */
export function interpolateThrustAtTime(
  spec: RocketMotorCurveSpec,
  timeSec: number
): number {
  if (!Number.isFinite(timeSec) || spec.samples.length === 0) {
    return 0;
  }

  const first = spec.samples[0];
  const last = spec.samples[spec.samples.length - 1];
  if (timeSec < first.timeSec || timeSec > last.timeSec) {
    return 0;
  }

  for (let i = 1; i < spec.samples.length; i += 1) {
    const left = spec.samples[i - 1];
    const right = spec.samples[i];
    if (timeSec <= right.timeSec) {
      const span = right.timeSec - left.timeSec;
      if (span <= 0) return right.thrustNewtons;
      const ratio = (timeSec - left.timeSec) / span;
      return left.thrustNewtons + ratio * (right.thrustNewtons - left.thrustNewtons);
    }
  }

  return 0;
}

/**
 * Resamples a variable-interval thrust curve onto a uniform dt grid for RK4 integration.
 */
export function resampleMotorThrustCurve(
  spec: RocketMotorCurveSpec,
  dtSec: number
): ThrustSamplePoint[] {
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    throw new Error('dtSec must be a positive finite time step.');
  }

  const burnEndSec = spec.samples[spec.samples.length - 1].timeSec;
  const resampled: ThrustSamplePoint[] = [];
  const stepCount = Math.ceil(burnEndSec / dtSec);

  for (let idx = 0; idx <= stepCount; idx += 1) {
    const t = Math.min(burnEndSec, Number((idx * dtSec).toFixed(6)));
    resampled.push({
      timeSec: t,
      thrustNewtons: Number(interpolateThrustAtTime(spec, t).toFixed(4)),
    });
    if (t >= burnEndSec) break;
  }

  return resampled;
}
