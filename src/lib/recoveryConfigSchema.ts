/**
 * Strict TypeScript contracts and invariant validators for dual-deployment
 * parachute recovery configurations and flight computer hardware presets.
 * Scheduled Milestone: Architecture & Scaffolding (2026-11-30).
 */

export type AltimeterHardwareModel =
  | 'altus_metrum_telemega'
  | 'perfectflite_stratologger_cf'
  | 'featherweight_raven4'
  | 'esp32_baro_imu';

export type DeploymentTriggerMode = 'apogee_baro' | 'altitude_agl' | 'backup_timer';

export interface ParachuteStageSpec {
  readonly stageName: 'drogue' | 'main';
  readonly diameterMeters: number;
  readonly dragCoefficient: number;
  readonly triggerMode: DeploymentTriggerMode;
  readonly deployAltitudeAglMeters: number;
  readonly backupDelaySec: number;
}

export interface DualDeploymentConfig {
  readonly profileId: string;
  readonly altimeter: AltimeterHardwareModel;
  readonly targetApogeeMeters: number;
  readonly drogue: ParachuteStageSpec;
  readonly main: ParachuteStageSpec;
  readonly machLockoutEnabled: boolean;
  readonly machLockoutSec: number;
}

export interface RecoveryValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export const ARC_DUAL_DEPLOY_PRESET: DualDeploymentConfig = {
  profileId: 'arc-2027-competition-baseline',
  altimeter: 'perfectflite_stratologger_cf',
  targetApogeeMeters: 233.2, // ~765 ft ARC target
  drogue: {
    stageName: 'drogue',
    diameterMeters: 0.305,
    dragCoefficient: 1.5,
    triggerMode: 'apogee_baro',
    deployAltitudeAglMeters: 233.2,
    backupDelaySec: 1.0,
  },
  main: {
    stageName: 'main',
    diameterMeters: 0.914,
    dragCoefficient: 1.75,
    triggerMode: 'altitude_agl',
    deployAltitudeAglMeters: 91.4, // 300 ft AGL
    backupDelaySec: 0.5,
  },
  machLockoutEnabled: false,
  machLockoutSec: 0.0,
};

function isFinitePositive(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

function isParachuteStageSpec(
  val: unknown,
  expectedName: 'drogue' | 'main'
): val is ParachuteStageSpec {
  if (!val || typeof val !== 'object') return false;
  const s = val as Record<string, unknown>;
  const validModes: readonly DeploymentTriggerMode[] = [
    'apogee_baro',
    'altitude_agl',
    'backup_timer',
  ];

  return (
    s.stageName === expectedName &&
    isFinitePositive(s.diameterMeters) &&
    isFinitePositive(s.dragCoefficient) &&
    validModes.includes(s.triggerMode as DeploymentTriggerMode) &&
    typeof s.deployAltitudeAglMeters === 'number' &&
    Number.isFinite(s.deployAltitudeAglMeters) &&
    s.deployAltitudeAglMeters >= 0 &&
    typeof s.backupDelaySec === 'number' &&
    Number.isFinite(s.backupDelaySec) &&
    s.backupDelaySec >= 0
  );
}

/**
 * Runtime type guard for DualDeploymentConfig.
 */
export function isDualDeploymentConfig(val: unknown): val is DualDeploymentConfig {
  if (!val || typeof val !== 'object') return false;
  const c = val as Record<string, unknown>;
  const validHardware: readonly AltimeterHardwareModel[] = [
    'altus_metrum_telemega',
    'perfectflite_stratologger_cf',
    'featherweight_raven4',
    'esp32_baro_imu',
  ];

  return (
    typeof c.profileId === 'string' &&
    c.profileId.trim().length > 0 &&
    validHardware.includes(c.altimeter as AltimeterHardwareModel) &&
    isFinitePositive(c.targetApogeeMeters) &&
    isParachuteStageSpec(c.drogue, 'drogue') &&
    isParachuteStageSpec(c.main, 'main') &&
    typeof c.machLockoutEnabled === 'boolean' &&
    typeof c.machLockoutSec === 'number' &&
    Number.isFinite(c.machLockoutSec) &&
    c.machLockoutSec >= 0
  );
}

/**
 * Validates physical safety invariants for a dual-deployment recovery setup.
 */
export function validateDualDeploymentConfig(
  config: DualDeploymentConfig
): RecoveryValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isDualDeploymentConfig(config)) {
    return {
      valid: false,
      errors: ['Configuration failed structural DualDeploymentConfig schema check'],
      warnings: [],
    };
  }

  if (config.main.deployAltitudeAglMeters >= config.targetApogeeMeters) {
    errors.push(
      `Main deploy altitude (${config.main.deployAltitudeAglMeters}m) must be below target apogee (${config.targetApogeeMeters}m)`
    );
  }

  if (config.main.diameterMeters <= config.drogue.diameterMeters) {
    warnings.push(
      'Main parachute diameter is not larger than drogue diameter; verify descent rate budget'
    );
  }

  if (config.main.deployAltitudeAglMeters < 45.0) {
    warnings.push('Main deployment altitude under 45m AGL increases hard-landing risk');
  }

  if (config.machLockoutEnabled && config.machLockoutSec <= 0) {
    errors.push('machLockoutSec must be > 0 when machLockoutEnabled is true');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
