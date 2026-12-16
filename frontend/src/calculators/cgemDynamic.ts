/**
 * CGEM-Dynamic v1. Research only. These hypotheses reduce the circulation to
 * lumped compartments. See docs/cgem-dynamic/{mathematical-formulation,parameter-registry}.
 * Díaz-Artiles et al. doi:10.1152/japplphysiol.00314.2019, Tables 4–5
 * PhysioNet RCVSim parameters.def and CVSim 21-comp-backend/main/initial.c
 * Copeland DOT/FAA/AM-23/6 pp. 3–5, MacDougall et al. PMID 8431186.
 */
import { integrateCgem } from './cgem';
import { exposure, fields, pilotConfig, researchInputs, subject, type CgemInput, type Signal } from './cgemInput';

declare const __APP_REVISION__: string | undefined;
export const version = 'cgem-dynamic-v1';
export const constants = {
  density: 1060, gravity: 9.80665, pascalPerMmHg: 133.322387415,
  blood: 5000, arterialUnstressed: 715, venousUnstressed: 2600, ca: 1.6, cv: 100,
  cvp: 5, hr: 67, flow: 5.9, lvLimit: 260, maxStroke: 270,
  legC: 20, abdomenC: 50, legR: 0.10, abdomenR: 0.07, legLimit: 1000, abdomenLimit: 1500,
  legHeight: 85, abdomenHeight: 10,
  arterialScale: 18, lowPressureScale: 5, rrGain: 0.009, resistanceGain: 0.05,
  venousGain: 20, contractilityGain: 0.007, lvElastance: 2.5,
  vagalDelay: 0.59, vagalPeak: 0.7, vagalEnd: 1, betaDelay: 2.5, betaPeak: 3.5, betaEnd: 15,
  alphaDelay: 2.5, alphaPeak: 3.5, alphaEnd: 30, veinDelay: 5, veinPeak: 10, veinEnd: 42,
  icp: 9, iop: 11, peripheral: 22, retinalOffset: 1.6, rMin: 0.4, rMax: 1.6,
  itpLimit: 130, transmission: 0.75, muscleLimit: 50, strain: 4, release: 1,
  trigger: 1.4, suitLimit: 12, fullCoverage: 0.7, maxSupportG: 9,
} as const;

export interface DynamicOptions {
  /** B resolves dependent venous beds. A pools their time response. */
  model?: 'A' | 'B';
  effort?: 'combined' | 'muscle' | 'respiratory';
  start_delay_s?: number;
  strain_s?: number;
  release_s?: number;
  fatigue_half_life_s?: number;
  /** Optional externally specified normalized effort, overrides G trigger and cycle. */
  activation?: Signal;
  volume_loss_ml?: number;
  blood_density_kg_m3?: number;
  heart_brain_cm?: number;
  /** Optional positive radial distance at heart for purely radial centrifugation. */
  radial_heart_m?: number;
  resting_map_mmHg?: number;
  resting_hr_bpm?: number;
  reflex_gain?: number;
  /** Number of integration substeps per ms, for numerical verification. */
  substeps?: 1 | 2 | 4;
}
export interface DynamicInput extends CgemInput { dynamic?: DynamicOptions }

const c = constants;
const positive = (x: number) => Math.max(0, x);
const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function settings(o: DynamicOptions) {
  fields(o, ['model','effort','start_delay_s','strain_s','release_s','fatigue_half_life_s','activation',
    'volume_loss_ml','blood_density_kg_m3','heart_brain_cm','radial_heart_m','resting_map_mmHg',
    'resting_hr_bpm','reflex_gain','substeps'], 'dynamic');
  if (Object.values(o).some(value => value === undefined)) throw new Error('Omit undefined dynamic parameters');
  const check = (name: keyof DynamicOptions, min: number, max: number) => {
    const x = o[name];
    if (x !== undefined && (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max)) {
      throw new Error(name + ' must be finite and in [' + min + ', ' + max + ']');
    }
  };
  check('start_delay_s', 0, 120); check('strain_s', 0.001, 120); check('release_s', 0, 120);
  check('fatigue_half_life_s', 0.001, 1e6); check('volume_loss_ml', 0, 500);
  check('blood_density_kg_m3', 1000, 1100); check('heart_brain_cm', 1, 60);
  check('radial_heart_m', 1, 1e4); check('resting_map_mmHg', 40, 200);
  check('resting_hr_bpm', 30, 90); check('reflex_gain', 0, 1.25);
  if (o.model !== undefined && !['A','B'].includes(o.model)) throw new Error('Choose model A or B');
  if (o.effort !== undefined && !['combined','muscle','respiratory'].includes(o.effort)) throw new Error('Unknown effort');
  if (o.substeps !== undefined && ![1,2,4].includes(o.substeps)) throw new Error('Invalid substeps');
  return { model: 'B', effort: 'combined', start_delay_s: 0, strain_s: c.strain, release_s: c.release,
    volume_loss_ml: 0, blood_density_kg_m3: c.density, resting_hr_bpm: c.hr, reflex_gain: 1, substeps: 1, ...o };
}

/** Pure delay followed by a first-order approximation to a triangular impulse
 * response. Preserve its delay and centroid. Release follows the longer tail. */
function effector(delay: number, peak: number, end: number, extra: number, dt: number) {
  const history = new Float64Array(Math.round((delay + extra) / dt));
  const attack = -Math.expm1(-3 * dt / (peak + end - 2 * delay));
  const recovery = -Math.expm1(-2 * dt / (end - peak));
  let index = 0, state = 0;
  return (drive: number) => {
    const past = history[index];
    history[index] = drive;
    index = (index + 1) % history.length;
    state += (past - state) * (Math.abs(past) > Math.abs(state) ? attack : recovery);
    return state;
  };
}

function reservoir(compliance: number, limit: number, resistance: number, initial: number) {
  const distension = (pressure: number) =>
    2 * limit / Math.PI * Math.atan(Math.PI * compliance * positive(pressure) / (2 * limit));
  const baseline = distension(initial);
  return { tau: compliance * resistance, target: (p: number) => distension(p) - baseline };
}

/** Signed pressure at a point above (+cm) or below the heart, relative to the heart.
 * Gz already includes gravity. Radial option integrates omega²r along the segment. */
export function gradient(cm: number, gz: number, density: number, radius?: number) {
  const h = cm / 100;
  return -density * c.gravity * gz * h * (radius ? 1 - h / (2 * radius) : 1) / c.pascalPerMmHg;
}

export function circulation(input: CgemInput, options: DynamicOptions = {}) {
  const profile = exposure(input);
  const duration = profile.ramps.reduce((t, [, n]) => t + n, 0) / 1000;
  const cfg = pilotConfig(input.pilot), s = subject(cfg), o = settings(options);
  const rest = o.resting_map_mmHg ?? s.rest;
  if (rest < 40 || rest > 200 || s.height < 100 || s.height > 250 || cfg.drug_delay_s > 120) {
    throw new Error('Outside dynamic pressure, height or delay domain');
  }
  if (input.research && Object.keys(input.research).some(k => !['delay','oxygen','heart_map_mmhg'].includes(k)) ||
    input.research && input.research.delay !== 'cumulative') throw new Error('Dynamic mode has its own delay and hydrostatics');
  const measured = input.research ? researchInputs(input.research, duration).map : null;
  const activation = o.activation === undefined ? null :
    researchInputs({ delay: 'cumulative', heart_map_mmhg: o.activation }, duration).map;
  if (o.activation?.values.some(v => v > 1)) throw new Error('Activation requires fractions in [0,1]');
  const dt = 0.001 / o.substeps;
  const eff = (delay: number, peak: number, end: number) => effector(delay, peak, end, cfg.drug_delay_s, dt);
  const fast = eff(c.vagalDelay, c.vagalPeak, c.vagalEnd);
  const slow = eff(c.betaDelay, c.betaPeak, c.betaEnd);
  const vessels = eff(c.alphaDelay, c.alphaPeak, c.alphaEnd);
  const tone = eff(c.veinDelay, c.veinPeak, c.veinEnd);
  const cos = Math.cos(cfg.seat_tilt_deg * Math.PI / 180);
  const scale = s.height / (s.male ? 176 : 163);
  const neck = (s.male ? 156.2 - 134.1 : 149 - 128.2) * cos;
  const eye = scale * (neck + (s.male ? 166.9 - 156.2 : 156.4 - 149));
  const brain = o.heart_brain_cm === undefined
    ? scale * (neck + (s.male ? 164.3 - 156.2 : (156.4 + 163 * 316 / 348) / 2 - 149))
    : o.heart_brain_cm * cos;
  const head = (cm: number) => gradient(cm, 1, o.blood_density_kg_m3, o.radial_heart_m);
  const hb = head(brain), he = head(eye), hp = head(eye + c.retinalOffset), hc = head(scale * neck);
  const hl = head(-c.legHeight * scale * cos / 2), ha = head(-c.abdomenHeight * scale * cos / 2);
  const leg = reservoir(c.legC, c.legLimit, c.legR, c.cvp + hl);
  const gut = reservoir(c.abdomenC, c.abdomenLimit, c.abdomenR, c.cvp + ha);
  const jointTau = (leg.tau * c.legC + gut.tau * c.abdomenC) / (c.legC + c.abdomenC);
  const q0 = c.flow * 1000 / 60, r0 = (rest - c.cvp) / q0, rr0 = 60 / o.resting_hr_bpm;
  const va0 = c.arterialUnstressed + c.ca * rest, vv0 = c.venousUnstressed + c.cv * c.cvp;
  const vc0 = c.blood - va0 - vv0;
  const cpp0 = rest + hb - c.icp;
  if (cpp0 <= 0) throw new Error('Resting cerebral pressure must exceed closing pressure');
  const autoGain = -Math.expm1(-dt / s.tau);
  const saturate = (x: number, width: number) => width * Math.atan(x / width);
  let central = vc0 - o.volume_loss_ml, arterial = va0, legs = 0, abdomen = 0;
  let held = 0, active = 0, resistance = clip(cpp0 / s.normal, c.rMin, c.rMax);
  let balance = 0, area = 0, min = Infinity, nadir = 0, recovery: number | null = null;
  let peak = -Infinity, peakAt = 0;
  const baseline = measured?.(0) ?? rest;
  const brainState = {
    heart_map_mmHg: baseline, brain_raw_mmHg: 0, eye_raw_mmHg: 0, carotid_raw_mmHg: 0,
    cpp_mmHg: 0, ocular_pp_mmHg: 0, peripheral_pp_mmHg: 0, closing_mmHg: 0, bank_resistance: resistance,
    cerebral_flow_ratio: 0, cerebral_venous_raw_mmHg: 0, icp_mmHg: c.icp, iop_mmHg: c.iop,
    onset_g_s: 0, delta_map_mmHg: 0,
  };
  const modeled = {
    ...brainState, heart_rate_bpm: 0, stroke_ml: 0, cardiac_output_l_min: 0, svr_mmHg_min_l: 0,
    central_ml: central, arterial_ml: arterial, venous_ml: vv0, leg_shift_ml: 0, abdominal_shift_ml: 0,
    venous_return_l_min: 0, peripheral_flow_l_min: 0, cvp_mmHg: 0, transmural_mmHg: 0,
    itp_change_mmHg: 0, compression_mmHg: 0, agsm: 0, sympathetic_mmHg: 0, vagal_withdrawal_mmHg: 0,
  };

  function advance(g: number, effort: number) {
    const coverage = Math.min(1, cfg.gsuit_coverage_fraction / c.fullCoverage);
    const span = clip((g - 1) / (c.maxSupportG - 1), 0, 1);
    const suit = Math.min(c.suitLimit, cfg.gsuit_max_psi) * (6894.757293 / c.pascalPerMmHg) * span * coverage;
    const muscle = o.effort === 'respiratory' ? 0 : effort * c.muscleLimit;
    const itp = Math.max(o.effort === 'muscle' ? 0 : c.itpLimit * effort, cfg.pbg_max_mmhg * span);
    const compression = Math.max(muscle, suit);
    const tm = rest + (arterial - va0) / c.ca;
    const cvp = positive(c.cvp + (central - vc0) / c.cv);
    const map = tm + c.transmission * itp;
    // Equal-weight aortic and carotid perturbations, zeroed in the initial seat.
    const afferent = o.reflex_gain * saturate(rest - map - hc * (g - 1) / 2, c.arterialScale);
    const low = o.reflex_gain * saturate(c.cvp - cvp, c.lowPressureScale);
    const vagal = fast(afferent), beta = slow(afferent);
    const alpha = vessels(afferent + low), venous = tone(afferent + low);
    const hr = 60 / Math.max(60 / (o.resting_hr_bpm * 3), rr0 - c.rrGain * (vagal + beta));
    const inotropy = Math.exp(c.contractilityGain * c.lvElastance * beta);
    const afterload = (c.lvLimit + rest) / (c.lvLimit + positive(tm));
    const sv = Math.min(c.maxStroke, q0 * rr0 * positive(central) / vc0 * afterload * inotropy);
    const co = hr * sv / 60;
    // Four parallel systemic territories. The resistance gain is applied to
    // their common equivalent, with a positive exponential continuation.
    const r = r0 * Math.exp(c.resistanceGain * alpha / (4 * r0));
    const out = positive(tm - cvp) / r;
    const target = cvp + itp - compression;
    let dl = (leg.target(target + hl * g) - c.venousGain * venous / 3 - legs) / (o.model === 'A' ? jointTau : leg.tau);
    let da = (gut.target(target + ha * g) - c.venousGain * venous * 2 / 3 - abdomen) / (o.model === 'A' ? jointTau : gut.tau);
    // A one-way return valve cannot supply extra volume to a distending bed.
    const filling = positive(dl) + positive(da);
    if (filling > out) {
      const fraction = out / filling;
      if (dl > 0) dl *= fraction;
      if (da > 0) da *= fraction;
    }
    const vr = positive(out - dl - da);
    legs += dt * dl;
    abdomen += dt * da;
    central += dt * (vr - co);
    arterial += dt * (co - out);
    const venousVolume = vv0 + legs + abdomen;
    balance = Math.max(balance, Math.abs(central + arterial + venousVolume - (c.blood - o.volume_loss_ml)));
    if (!Number.isFinite(balance) || central < 0 || arterial < 0 || venousVolume < 0) throw new Error('Invalid circulatory state');
    modeled.heart_rate_bpm = hr;
    modeled.stroke_ml = sv;
    modeled.cardiac_output_l_min = co * 0.06;
    modeled.svr_mmHg_min_l = r / 0.06;
    modeled.venous_return_l_min = vr * 0.06;
    modeled.peripheral_flow_l_min = out * 0.06;
    modeled.central_ml = central;
    modeled.arterial_ml = arterial;
    modeled.venous_ml = venousVolume;
    modeled.leg_shift_ml = legs;
    modeled.abdominal_shift_ml = abdomen;
    modeled.itp_change_mmHg = itp;
    modeled.compression_mmHg = compression;
    modeled.agsm = effort;
    modeled.sympathetic_mmHg = alpha;
    modeled.vagal_withdrawal_mmHg = vagal;
    modeled.transmural_mmHg = rest + (arterial - va0) / c.ca;
    modeled.cvp_mmHg = positive(c.cvp + (central - vc0) / c.cv) + itp;
    modeled.heart_map_mmHg = modeled.transmural_mmHg + c.transmission * itp;
  }

  // Returned state is reused at 1 kHz. The clock snapshots it only on output.
  function step(ms: number, g: number, rate: number): typeof brainState & Partial<typeof modeled> {
    const state = measured ? brainState : modeled;
    const observation = measured?.(ms);
    const envelope = activation?.(ms);
    for (let i = 1; i <= o.substeps; i++) {
      const load = g - (o.substeps - i) * dt * rate;
      if (observation !== undefined) state.heart_map_mmHg = observation;
      else {
        held = load > c.trigger ? held + dt : 0;
        const t = held - dt - o.start_delay_s;
        const on = t >= 0 && t % (o.strain_s + o.release_s) < o.strain_s;
        const demand = envelope ?? (on ? 1 : 0);
        const fatigue = o.fatigue_half_life_s ? 2 ** (-active / o.fatigue_half_life_s) : 1;
        active += dt * demand;
        advance(load, demand * fatigue * cfg.agsm_effectiveness);
      }
      const map = state.heart_map_mmHg;
      state.carotid_raw_mmHg = map + hc * load;
      state.brain_raw_mmHg = map + hb * load;
      state.eye_raw_mmHg = map + he * load;
      state.cerebral_venous_raw_mmHg = (measured ? c.cvp : modeled.cvp_mmHg) + hb * load;
      state.closing_mmHg = Math.max(state.icp_mmHg, state.cerebral_venous_raw_mmHg);
      state.cpp_mmHg = positive(state.brain_raw_mmHg - state.closing_mmHg);
      state.ocular_pp_mmHg = positive(state.eye_raw_mmHg - c.iop);
      state.peripheral_pp_mmHg = positive(map + hp * load - c.peripheral);
      resistance += (clip(state.cpp_mmHg / s.normal, c.rMin, c.rMax) - resistance) * autoGain;
      state.bank_resistance = resistance;
      state.cerebral_flow_ratio = state.cpp_mmHg / resistance / s.normal;
      state.delta_map_mmHg = map - baseline;
      state.onset_g_s = rate;
      area += positive(baseline - map) * dt;
    }
    if (state.heart_map_mmHg < min) { min = state.heart_map_mmHg; nadir = ms; recovery = null; }
    if (min < baseline && recovery === null && state.heart_map_mmHg >= baseline) recovery = ms;
    if (state.heart_map_mmHg > peak) { peak = state.heart_map_mmHg; peakAt = ms; }
    return state;
  }

  return { step, parameters: o, baseline, measured: !!measured,
    summary: () => ({ max_volume_error_ml: measured ? null : balance, deficit_mmHg_s: area,
      nadir_ms: nadir, recovery_ms: recovery, peak_ms: peakAt, peak_mmHg: peak }) };
}
export type Circulation = ReturnType<typeof circulation>;
export type Hemodynamics = ReturnType<Circulation['step']>;

/** CGEM-Dynamic. Measured heart MAP takes precedence and suppresses pump estimates.
 * Reference: Díaz-Artiles et al., doi:10.1152/japplphysiol.00314.2019.
 * Exploratory reductions. No fitness, tolerance or clinical inference.
 */
export function simulateCgemDynamic(input: DynamicInput) {
  const { dynamic, ...base } = input;
  const engine = circulation(base, dynamic);
  const run = integrateCgem({ ...base, research: base.research ?? { delay: 'cumulative' } }, engine);
  const mode = engine.measured ? 'measured' : 'research';
  return { ...run, engine: version + '-' + mode, mode, model_version: version,
    source_revision: typeof __APP_REVISION__ === 'string' ? __APP_REVISION__ : version,
    reference_revision: run.source_revision, parameters: engine.parameters, constants,
    solver: { name: 'explicit volume balance / exponential lag', dt_ms: 1 / engine.parameters.substeps },
    input, baseline_mmHg: engine.baseline, summary: engine.summary(),
    warnings: [...run.warnings, engine.measured
      ? 'Measured heart MAP replaces the pump. Other channels are modeled with assumed downstream pressures.'
      : 'Exploratory volume and reflex model. AGSM is a scenario input. Raw gradients can be negative.',
    'FAA reserve thresholds applied to experimental pressure and flow proxies. Event accuracy is unknown.',
    ...(engine.measured || !run.pilot.agsm_effectiveness ? [] :
      ['Effort and release are imposed. Abrupt pressure troughs can exaggerate modeled impairment.']),
    ...(engine.measured || run.pilot.gsuit_max_psi <= c.suitLimit ? [] :
      ['Dynamic suit pressure is limited to 12 psi.'])] };
}
