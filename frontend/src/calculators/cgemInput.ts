/** Shared input conventions from CGEM d520f873, exposure.py and physiology/engine.py. */
import profiles from './cgemProfiles.json';

export type Maneuver = keyof typeof profiles;
export const pilotDefaults = {
  who_profile: 2 as number | null, male: 1, height_cm: 179,
  baseline_systolic_bp: 120, baseline_diastolic_bp: 80, max_systolic_bp: 177, max_diastolic_bp: 80,
  heart_response_tau_s: 2.5, conbank_s: 7.1, lifebank_s: 180, dehydration_level: 0,
  gsuit_max_psi: 0, gsuit_coverage_fraction: 0, agsm_effectiveness: 0, pbg_max_mmhg: 0,
  seat_tilt_deg: 10, drug_delay_s: 0, non_agsm_tensing_limit_mmhg: 0,
  g_tolerance_multiplier: 1, pretest_other_strain_mmhg: 0,
};
export type CgemPilot = typeof pilotDefaults;

export interface Signal {
  time_s: number[];
  values: number[];
  max_gap_s?: number;
}
export interface Research {
  delay: 'cumulative' | 'capped' | 'recovering';
  recovery_tau_s?: number;
  resistance_tau_s?: number;
  signed_hydrostatics?: boolean;
  heart_map_mmhg?: Signal;
  oxygen?: { hb_g_dl: number; sao2_fraction: Signal; pao2_mmhg: Signal; reference_ml_dl: number };
}

export interface CgemInput {
  /** Choose one catalog ID or trace. */
  maneuver?: Maneuver;
  /** Linear interpolation. Start at 0 s, +1 G. Integer millisecond grid, up to 120 s and ±15 G. */
  trace?: { time_s: number[]; gz: number[] };
  /** Default standard 2. Set who_profile to null to enable custom physiology. */
  pilot?: Partial<CgemPilot>;
  /** Omit for reference arithmetic. Providing this selects an experimental double-precision run. */
  research?: Research;
  /** Output spacing in ms. State updates always use 1 ms. Ends and transitions always retained. */
  sampleInterval_ms?: number;
}

export function fields(obj: unknown, allowed: string[], label: string) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error(label + ' must be an object');
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) throw new Error('Unknown ' + label + ' field: ' + key);
  }
}

function range(key: string, value: number, min = 0, max = 1e6) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(key + ' must be finite and in [' + min + ', ' + max + ']');
  }
  return value;
}

// Python round uses nearest-even at exact decimal ties. A binary float can only
// be such a tie when multiplying it by 2^digits produces an exact half integer.
export function roundInput(x: number, digits = 1) {
  const twice = Math.abs(x) * 2 ** (digits + 1);
  if (Number.isInteger(twice) && twice % 2 === 1) {
    const low = Math.floor(Math.abs(x) * 10 ** digits);
    return Math.sign(x) * (low + low % 2) / 10 ** digits;
  }
  return Number(x.toFixed(digits));
}

export function pilotConfig(pilot: Partial<CgemPilot> = {}) {
  fields(pilot, Object.keys(pilotDefaults), 'pilot');
  const cfg = { ...pilotDefaults, ...pilot };
  for (const [key, value] of Object.entries(cfg)) {
    if (key === 'who_profile' && value === null) continue;
    if (value === null) throw new Error(key + ' cannot be null');
    range(key, value, key === 'seat_tilt_deg' ? -90 : 0, key === 'seat_tilt_deg' ? 90 : 1e6);
  }
  if (cfg.who_profile !== null && (!Number.isInteger(cfg.who_profile) || cfg.who_profile < 1 || cfg.who_profile > 6)) {
    throw new Error('who_profile must be 1–6 or null for a custom subject');
  }
  if (![0, 1].includes(cfg.male)) throw new Error('Custom sex code must be 0 or 1');
  for (const key of ['dehydration_level', 'gsuit_coverage_fraction', 'agsm_effectiveness'] as const) {
    range(key, cfg[key], 0, 1);
  }
  range('pbg_max_mmhg', cfg.pbg_max_mmhg, 0, 60);
  return cfg;
}

export function subject(c: CgemPilot) {
  if (c.who_profile !== null) {
    const i = (c.who_profile - 1) % 3;
    return {
      male: c.who_profile <= 3, height: [162.5, 179, 195.6][i], normal: [54, 49.5, 45][i],
      conscious: 18 + i, living: 8 + i, tau: 2 + 0.5 * i, reserve: [15, 7.1, 5][i], life: 180,
      rest: [110, 100, 80][i], maximum: [155.5, 128.5, 103, 140, 116.5, 95.5][c.who_profile - 1],
    };
  }
  const q = (x: number, digits = 1) => range('Rounded subject parameter', roundInput(x, digits), 0.01);
  function pressure(s: number, d: number) {
    const sys = q(s - 10 * c.dehydration_level);
    const dia = q(d - 5 * c.dehydration_level);
    if (sys <= dia) throw new Error('Systolic pressure must exceed diastolic pressure');
    return (sys + dia) / 2;
  }
  return {
    male: c.male === 1, height: q(c.height_cm), normal: q(49.5 * (1 - 0.1 * c.dehydration_level)),
    conscious: 19, living: 9, tau: q(c.heart_response_tau_s, 2), reserve: q(c.conbank_s), life: q(c.lifebank_s),
    rest: pressure(c.baseline_systolic_bp, c.baseline_diastolic_bp),
    maximum: pressure(c.max_systolic_bp, c.max_diastolic_bp),
  };
}

function validateArrays(t: number[], v: number[]) {
  if (!Array.isArray(t) || !Array.isArray(v) || t.length !== v.length || t.length < 2 || t.length > 120001) {
    throw new Error('Expected 2–120001 paired samples');
  }
  for (let i = 0; i < t.length; i++) {
    if (!Number.isFinite(t[i]) || !Number.isFinite(v[i]) || (i > 0 && t[i] <= t[i - 1])) {
      throw new Error('Require finite numbers with strictly increasing times');
    }
  }
}

export function exposure(input: CgemInput) {
  fields(input, ['maneuver', 'trace', 'pilot', 'research', 'sampleInterval_ms'], 'CGEM');
  const { maneuver, trace } = input;
  if ((maneuver === undefined) === (trace === undefined)) throw new Error('Specify exactly one maneuver or trace');
  if (maneuver !== undefined) {
    if (typeof maneuver !== 'string' || !Object.hasOwn(profiles, maneuver)) throw new Error('Unknown CGEM maneuver');
    return profiles[maneuver];
  }
  fields(trace, ['time_s', 'gz'], 'trace');
  const { time_s: t, gz } = trace!;
  validateArrays(t, gz);
  if (t[0] !== 0 || Math.abs(gz[0] - 1) > 1e-8 || t[t.length - 1] > 120 || gz.some(g => Math.abs(g) > 15)) {
    throw new Error('Start at 0 s and +1 G. The trace envelope is 120 s and ±15 G.');
  }
  const ramps: number[][] = [];
  let previous = 0;
  for (let i = 1; i < t.length; i++) {
    const ms = Math.round(t[i] * 1000);
    if (Math.abs(ms - t[i] * 1000) > 1e-7 || ms <= previous) throw new Error('Use distinct integer millisecond times');
    ramps.push([Number(((gz[i] - gz[i - 1]) * 1000 / (ms - previous)).toPrecision(12)), ms - previous]);
    previous = ms;
  }
  return { name: 'Custom Gz trace', category: 'trace', sha256: null, kind: 'linear', ramps };
}

function sampler(signal: Signal, duration: number, upper = 1e6) {
  fields(signal, ['time_s', 'values', 'max_gap_s'], 'signal');
  const { time_s: t, values, max_gap_s: gap } = signal;
  validateArrays(t, values);
  if (t[0] > 0 || t[t.length - 1] < duration) throw new Error('Telemetry must cover the entire exposure');
  if (gap !== undefined) range('max_gap_s', gap, Number.MIN_VALUE);
  for (let i = 0; i < t.length; i++) {
    range('Telemetry value', values[i], 0, upper);
    if (gap !== undefined && i > 0 && t[i] - t[i - 1] > gap + 1e-12) throw new Error('Telemetry exceeds max_gap_s');
  }
  let next = 1;
  return (ms: number) => {
    const now = ms / 1000;
    while (t[next] < now) next++;
    const frac = (now - t[next - 1]) / (t[next] - t[next - 1]);
    return values[next - 1] + frac * (values[next] - values[next - 1]);
  };
}

export function researchInputs(r: Research, duration: number) {
  fields(r, ['delay','recovery_tau_s','resistance_tau_s','signed_hydrostatics','heart_map_mmhg','oxygen'], 'research');
  if (!['cumulative', 'capped', 'recovering'].includes(r.delay)) throw new Error('Choose a research delay model');
  if ((r.delay === 'recovering') !== (r.recovery_tau_s !== undefined)) throw new Error('Only recovering requires recovery_tau_s');
  if (r.signed_hydrostatics !== undefined && typeof r.signed_hydrostatics !== 'boolean') throw new Error('Expected a signed_hydrostatics boolean');
  const positive = (x: number) => range('Research parameter', x, 1e-12);
  const decay = r.recovery_tau_s === undefined ? 1 : Math.exp(-0.001 / positive(r.recovery_tau_s));
  const gain = r.resistance_tau_s === undefined ? 1 : -Math.expm1(-0.001 / positive(r.resistance_tau_s));
  if (r.heart_map_mmhg !== undefined && r.delay !== 'cumulative') throw new Error('Measured MAP bypasses delay');
  const map = r.heart_map_mmhg === undefined ? null : sampler(r.heart_map_mmhg, duration);
  const o = r.oxygen;
  if (o === undefined) return { decay, gain, map, oxygen: null };
  fields(o, ['hb_g_dl','sao2_fraction','pao2_mmhg','reference_ml_dl'], 'oxygen');
  const hb = positive(o.hb_g_dl), ref = positive(o.reference_ml_dl);
  const sat = sampler(o.sao2_fraction, duration, 1), pa = sampler(o.pao2_mmhg, duration);
  return { decay, gain, map, oxygen: (ms: number) => (1.34 * hb * sat(ms) + 0.003 * pa(ms)) / ref };
}
