/**
 * FAA CAMI CGEM 1.1.0.1 external profile calculation. TypeScript port of
 * cgem_ext/physiology/{engine,research}.py at d520f873. Original FAA source
 * and notice: https://github.com/strikerdlm/CAMI-Gz-Effects-Model-CGEM-/tree/d520f8732ab713387c9cb9474a8a27bb99d0fe48/src
 * f() retains the reference's float32 operation boundaries. Research uses doubles.
 */
import { exposure, pilotConfig, researchInputs, roundInput, subject, type CgemInput } from './cgemInput';
import type { Circulation, Hemodynamics } from './cgemDynamic';

type Precision = (x: number) => number;
const endpoints = ['gloc', 'greyout', 'blackout'] as const;
type Endpoint = typeof endpoints[number];
interface Transition { time_ms: number; endpoint: Endpoint; impaired: boolean }
interface Channel { flow_dl_min: number; reserve_s: number; life_s: number; counter: number }
export interface CgemSample {
  time_ms: number;
  gz: number;
  requested_gz: number;
  hlap_mmHg: number;
  cpp_mmHg: number;
  resistance: number;
  oxygen_ratio: number;
  gloc: Channel;
  greyout: Channel;
  blackout: Channel;
  hemodynamics?: Hemodynamics;
}

function bank(s: ReturnType<typeof subject>, eye: boolean, f: Precision) {
  const capacity = f(eye ? 5.04 : s.reserve), full = f(eye ? 180 : s.life);
  const fc = f(s.conscious), fl = f(s.living), dt = f(0.001);
  const factor = f(fl / (fc - fl)), refill = eye ? f(f(5.04) / f(2.74)) : 1;
  const state = { flow_dl_min: 0, reserve_s: capacity, life_s: full, counter: 0 };

  // Refill life first. A recovery requires full reserve, not simply positive flow.
  function step(flow: number) {
    const impaired = state.counter % 2 === 1;
    let { reserve_s: bc, life_s: bl } = state;
    const dpc = f(f(f(dt * Math.max(f(flow - fl), 0)) / (fc - fl)) - dt);
    const dpl = f(f(f(dt * flow) / fl) - dt);
    if (flow < fl) {
      bc = Math.max(0, f(bc - dt));
      bl = f(bl + dpl);
    } else if (impaired && flow < fc) {
      bl = Math.min(full, f(bl + dpl));
    } else if (bl < full) {
      bl = f(bl + dpl);
      const extra = Math.max(0, f(bl - full));
      bl = Math.min(bl, full);
      const gain = impaired ? f(f(extra * refill) * factor) : f(f(extra * factor) * refill);
      bc = Math.min(capacity, f(f(bc + gain) - dt));
      if (impaired || flow < fc) bc = Math.max(0, bc);
    } else if (flow < fc) {
      bc = Math.max(0, f(bc + dpc));
    } else if (bc < capacity) {
      bc = Math.min(capacity, f(bc + f(dpc * refill)));
    }
    state.flow_dl_min = flow;
    state.life_s = bl;
    state.reserve_s = bc;
    const changed = impaired ? flow >= fc && bc >= capacity : flow < fc && bc <= 0;
    if (changed) state.counter++;
    return changed;
  }
  return { state, step };
}

function geometry(s: ReturnType<typeof subject>, tilt: number, reduction: number, f: Precision, research: boolean) {
  const cos = f(Math.cos(f(f(f(tilt * 2) * f(research ? Math.PI : 3.141592)) / 360)));
  // BloodO2 uses a different pi literal in the original reference.
  const projection = f(Math.cos(f(f(tilt * f(research ? Math.PI : 3.12415926)) / 180)));
  const brain = s.male ? f(164.3) : f(f(f(156.4) + f(f(163 * 316) / 348)) / 2);
  const neck = f(s.male ? 156.2 : 149), heart = f(s.male ? 134.1 : 128.2);
  const scale = f(f(s.height) / (s.male ? 176 : 163));
  const height = (point: number) => f(f(scale * f(f(point - neck) + f(f(neck - heart) * cos))) - f(reduction * cos));
  const eye = height(f(s.male ? 166.9 : 156.4));
  return { projection, gradients: [height(brain), f(eye + f(1.6)), eye].map(h => f(h * f(-0.7335))) };
}

/**
 * CAMI G-Effects Model (CGEM). Replay signed axial Gz for an aerobatic maneuver or trace.
 * Captures simulated greyout, blackout, G-LOC and recovery. Null means no loss observed
 * during this run. Research and education only. No individual tolerance or clearance inference.
 * Reference: Copeland, CGEM User’s Guide, DOT/FAA/AM-23/5, doi:10.21949/1524438.
 */
export function simulateCgem(input: CgemInput) {
  return integrateCgem(input);
}

/** Internal shared exposure clock and FAA event banks. No alternative by default. */
export function integrateCgem(input: CgemInput, circulation?: Circulation) {
  const profile = exposure(input);
  const interval = input.sampleInterval_ms === undefined ? 20 : input.sampleInterval_ms;
  if (!Number.isInteger(interval) || interval < 1 || interval > 120000) throw new Error('sampleInterval_ms must be an integer in [1, 120000]');
  const duration = profile.ramps.reduce((n, [, length]) => n + length, 0);
  const cfg = pilotConfig(input.pilot), s = subject(cfg);
  const r = input.research;
  const research = r === undefined ? null : researchInputs(r, duration / 1000);
  const f: Precision = research ? x => x : Math.fround;
  const dt = f(0.001);
  const psi = f(Math.min(15, roundInput(cfg.gsuit_max_psi)));
  const coverage = f(roundInput(cfg.gsuit_coverage_fraction, 2)), cover = Math.min(2, f(coverage / f(0.35)));
  const agsm = f(f(f(roundInput(cfg.agsm_effectiveness, 2)) * 130) * 0.75);
  const pbg = f(roundInput(cfg.pbg_max_mmhg)), slope = psi === 0 ? -1.5 : f(2.5 * cover);
  const drug = f(f(roundInput(cfg.drug_delay_s)) * 1000);
  const limit = f(Math.min(50, roundInput(cfg.non_agsm_tensing_limit_mmhg)));
  const inv = f(1 / f(f(s.tau) * 1000));
  const { projection, gradients } = geometry(s, f(roundInput(cfg.seat_tilt_deg)), coverage > 0 ? f(psi * f(0.6)) : 0, f, !!r);
  const rest = f(s.rest), normal = f(s.normal);
  const channels = [bank(s, false, f), bank(s, true, f), bank(s, true, f)];
  const transitions: Transition[] = [], samples: CgemSample[] = [];
  const first: Record<Endpoint, number | null> = { gloc: null, greyout: null, blackout: null };
  let ms = 0, g = 1, elapsed = 0, delay = 0, sumRate = 0, resistance = f(1.6);
  let minReserve = Infinity, minPressure = Infinity, nativeReserve = Infinity, nativePressure = Infinity;
  let minG = Infinity, maxG = -Infinity, negative = 0, positiveArea = 0, negativeArea = 0, peakRate = 0;
  const levels = [2, 4, 6, 8].map(gz => ({ gz, total_ms: 0, longest_ms: 0, current: 0 }));
  let support = 0, rise = 0;
  function pressure(held: number) {
    const tensing = Math.min(f(f(50 * held) / 30000), limit);
    const adj = Math.max(f(f(held - drug) - delay), 0);
    const exp = f(Math.exp(f(-inv * adj)));
    return f(f(rest + f(rise * f(1 - exp))) + (support > tensing ? 0 : tensing));
  }

  for (const [rate, length] of profile.ramps) {
    const delta = f(f(rate) * dt);
    peakRate = Math.max(peakRate, Math.abs(rate));
    for (let step = 0; step < length; step++) {
      ms++;
      // Requested exposure is computed independently of float32 integration drift.
      sumRate += rate;
      const requested = Math.round((1 + sumRate / 1000) * 1e8) / 1e8;
      minG = Math.min(minG, requested);
      maxG = Math.max(maxG, requested);
      if (requested < 0) negative++;
      positiveArea += Math.round(Math.max(0, requested - 1) * 1e8);
      negativeArea += Math.round(Math.max(0, -requested) * 1e8);
      for (const level of levels) {
        if (requested >= level.gz) {
          level.total_ms++;
          level.longest_ms = Math.max(level.longest_ms, ++level.current);
        } else level.current = 0;
      }
      g = f(g + delta);
      elapsed = g <= f(1.4) ? 0 : elapsed + 1;
      delay = g <= 0 ? delay + 1 : delay * (research?.decay ?? 1);
      if (r?.delay === 'capped') delay = Math.min(5000, delay);
      const span = Math.min(8, Math.max(0, f(g - 1)));
      const suit = f(f(f(f(psi * 3) * cover) * span) / 8);
      support = g < 1 ? 0 : f(Math.max(agsm, suit) + f(f(pbg * span) / 8));
      rise = f(f(f(f(s.maximum) - rest) + support) + f(slope * g));
      const cardio = circulation?.step(ms, requested, rate);
      const hlap = cardio?.heart_map_mmHg ?? research?.map?.(ms) ?? pressure(elapsed);
      const effective = r?.signed_hydrostatics ? g : Math.abs(g);
      const cpp = cardio?.cpp_mmHg ?? Math.max(0, f(f(hlap + f(gradients[0] * effective)) - 9));
      let grid = Math.min(160, Math.max(40, Math.floor(f(f(cpp / normal) * 100)) + 1));
      if (f(cpp / f(grid / 100)) < normal) grid = Math.max(40, grid - 1);
      const target = effective <= f(1.4) ? f(1.6) : f(grid / 100);
      resistance = cardio?.bank_resistance ?? (research ? research.gain * target + (1 - research.gain) * resistance : target);
      const projected = f(g * projection);
      const oxygen = research?.oxygen?.(ms) ?? f(Math.min(100, Math.max(0, f(f(100 * f(13.5 - projected)) / 9))) / 100);
      let changed = false;
      for (let k = 0; k < 3; k++) {
        const p = k === 0 ? cpp : cardio ? (k === 1 ? cardio.peripheral_pp_mmHg : cardio.ocular_pp_mmHg)
          : f(f(hlap + f(gradients[k] * effective)) - (k === 1 ? 22 : 11));
        const flow = f(Math.min(normal, Math.max(0, f(p / resistance))) * oxygen);
        if (channels[k].step(flow)) {
          const endpoint = endpoints[k], impaired = channels[k].state.counter % 2 === 1;
          transitions.push({ time_ms: ms, endpoint, impaired });
          if (impaired && first[endpoint] === null) first[endpoint] = ms / 1000;
          changed = true;
        }
      }

      const reserve = channels[0].state.reserve_s;
      minReserve = Math.min(minReserve, reserve);
      minPressure = Math.min(minPressure, hlap);
      // Native periodic records pair 999, 1999, ... ms states with pressure one
      // tick later. Transitions use their own clock, even on the same tick.
      if (changed) {
        nativeReserve = Math.min(nativeReserve, reserve);
        nativePressure = Math.min(nativePressure, hlap);
      }
      if (!circulation && ms % 1000 === 999 && ms < duration) {
        nativeReserve = Math.min(nativeReserve, reserve);
        nativePressure = Math.min(nativePressure, research?.map?.(ms + 1) ?? pressure(elapsed + 1));
      }
      if (changed || ms === 1 || ms === duration || ms % interval === 0) {
        samples.push({ time_ms: ms, gz: g, requested_gz: requested, hlap_mmHg: hlap, cpp_mmHg: cpp,
          resistance, oxygen_ratio: oxygen, gloc: { ...channels[0].state },
          greyout: { ...channels[1].state }, blackout: { ...channels[2].state },
          ...(cardio && { hemodynamics: { ...cardio } }) });
      }
    }
  }
  const warnings = ['Simulated axial Gz only. No individual tolerance, fitness or clearance inference.'];
  if (peakRate > 10) warnings.push('Onset exceeds 10 G/s. Abrupt profile steps can produce artificial peaks.');
  if (cfg.who_profile !== null && input.pilot && Object.keys(input.pilot).some(k =>
    ['male','height_cm','baseline_systolic_bp','baseline_diastolic_bp','max_systolic_bp','max_diastolic_bp',
      'heart_response_tau_s','conbank_s','lifebank_s','dehydration_level'].includes(k))) {
    warnings.push('Standard subject overrides custom physiology and dehydration.');
  }
  if (cfg.pretest_other_strain_mmhg !== 0 || cfg.g_tolerance_multiplier !== 1) warnings.push('Pretest strain and tolerance multiplier are inactive in external mode.');
  if (research) warnings.push('Experimental double-precision hypothesis. Uncalibrated.');
  return {
    engine: research ? 'cgem-ts-research-v1' : 'cgem-ts-reference-v1',
    source_revision: 'd520f8732ab713387c9cb9474a8a27bb99d0fe48', decision_eligible: false,
    maneuver: input.maneuver ?? null, profile: profile.name, input_kind: profile.kind, source_sha256: profile.sha256,
    pilot: cfg, research: r ?? null, sampleInterval_ms: interval, duration_s: duration / 1000,
    exposure: { g_min: minG, g_max: maxG, g_peak_abs: Math.max(Math.abs(minG), Math.abs(maxG)),
      dgdt_max_g_per_s: peakRate, negative_s: negative / 1000,
      positive_area_g_s: positiveArea / 1e11, negative_area_g_s: negativeArea / 1e11,
      levels: levels.map(({ gz, total_ms, longest_ms }) => ({ gz, total_ms, longest_ms })) },
    time_to_greyout_s: first.greyout, time_to_blackout_s: first.blackout, time_to_gloc_s: first.gloc,
    min_reserve_1ms_s: minReserve, min_hlap_1ms_mmHg: minPressure,
    native_schedule: { hlap_min_mmHg: !circulation && Number.isFinite(nativePressure) ? nativePressure : null,
      c_bank_min_s: !circulation && Number.isFinite(nativeReserve) ? nativeReserve : null },
    transitions, samples, warnings,
  };
}
