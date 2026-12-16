// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { simulateCgem } from './cgem';
import type { CgemInput, Maneuver } from './cgemInput';
import profiles from './cgemProfiles.json';
import vectors from './fixtures/cgem-v2.json';

describe('CAMI CGEM external profiles', () => {
  it('replays every frozen v2 event clock and printed pressure/reserve minimum', () => {
    const ids = Object.keys(profiles) as Maneuver[];
    expect(ids).toHaveLength(72);
    expect(ids.filter(id => profiles[id].kind === 'rate_g_per_s')).toHaveLength(7);
    expect(vectors).toHaveLength(27);
    let checked = 0, maxError = 0;
    for (const { pilot, targets } of vectors) {
      expect(targets).toHaveLength(ids.length);
      ids.forEach((maneuver, i) => {
        const run = simulateCgem({ maneuver, pilot, sampleInterval_ms: 120000 });
        const expected = targets[i];
        const actual = [run.time_to_greyout_s, run.time_to_blackout_s, run.time_to_gloc_s,
          run.native_schedule.hlap_min_mmHg, run.native_schedule.c_bank_min_s];
        actual.forEach((value, k) => {
          const oracle = expected[k];
          const error = value === oracle ? 0 : value == null || oracle == null ? Infinity : Math.abs(value - oracle);
          if (error > (k < 3 ? 0 : 0.00051)) throw Error(JSON.stringify({ maneuver, pilot, expected, actual }));
          maxError = Math.max(error, maxError);
          checked++;
        });
      });
    }
    expect(checked).toBe(9720);
    expect(maxError).toBeLessThanOrEqual(0.00051);
  }, 120000);

  it('retains simultaneous transitions and returns independently of display spacing', () => {
    const run = simulateCgem({ maneuver: 'high_g_turn', sampleInterval_ms: 5000 });
    expect(run.time_to_greyout_s).toBe(6.543);
    expect(run.time_to_blackout_s).toBe(6.543);
    expect(run.time_to_gloc_s).toBeNull();
    expect(run.samples.map(s => s.time_ms)).toEqual([1, 5000, 6543, 9513]);
    expect(run.samples[2].greyout.counter).toBe(1);
    const trace = { time_s: [0, 0.1, 12, 12.1, 42], gz: [1, 10, 10, 1, 1] };
    const recover = simulateCgem({ trace, sampleInterval_ms: 5000 });
    expect(recover.transitions.filter(t => t.endpoint === 'gloc').map(t => t.impaired)).toEqual([true, false]);
    expect(recover.samples.at(-1)?.gloc.counter).toBe(2);
    expect(recover.min_reserve_1ms_s).toBe(0);
    expect(recover.decision_eligible).toBe(false);
  });

  it('matches Python custom subject and double-precision research clocks', () => {
    const pilot = { who_profile: null, male: 0, height_cm: 164, baseline_systolic_bp: 113, baseline_diastolic_bp: 75,
      agsm_effectiveness: 0.15, gsuit_max_psi: 2.4, gsuit_coverage_fraction: 0.5, pbg_max_mmhg: 4,
      seat_tilt_deg: 24.1, drug_delay_s: 0.3, non_agsm_tensing_limit_mmhg: 2, dehydration_level: 0.23 };
    const input = { maneuver: 'outside_inside_vert8', pilot } as const;
    // Python simulate_profile at d520f873, all post-step transitions in ms.
    const cases = [
      [undefined, [26145, 29997, 33755, 37583], 3.3283582],
      [{ delay: 'cumulative' }, [26145, 29997, 33746, 37568], 3.3312937828],
      [{ delay: 'capped' }, [26145, 34315], 3.3312937828],
      [{ delay: 'recovering', recovery_tau_s: 3, resistance_tau_s: 0.7, signed_hydrostatics: true }, [], 4.0998281328],
    ] as const;
    for (const [research, clocks, reserve] of cases) {
      const run = simulateCgem({ ...input, research });
      expect(run.transitions.map(t => t.time_ms)).toEqual(clocks);
      expect(run.min_reserve_1ms_s).toBeCloseTo(reserve, 6);
    }
  });

  it('keeps measured inputs explicit and distinguishes a missing native sample', () => {
    const trace = { time_s: [0, 0.1], gz: [1, -1] };
    const signal = { time_s: [0, 0.1], values: [100, 110] };
    const run = simulateCgem({ trace, research: { delay: 'cumulative', heart_map_mmhg: signal,
      oxygen: { hb_g_dl: 15, sao2_fraction: { ...signal, values: [1, 1] }, pao2_mmhg: signal, reference_ml_dl: 20 } } });
    expect(run.samples.at(-1)?.hlap_mmHg).toBe(110);
    expect(run.samples.at(-1)?.oxygen_ratio).toBeCloseTo(1.0215, 8);
    expect(run.exposure.negative_s).toEqual(0.05);
    expect(run.native_schedule.c_bank_min_s).toBeNull();
    expect(run.min_reserve_1ms_s).toBe(7.1);
    expect(() => simulateCgem({ trace, research: { delay: 'cumulative', heart_map_mmhg: { ...signal, max_gap_s: 0.05 } } })).toThrow(/gap/);
  });

  it.each([
    {}, { maneuver: 'constructor' }, { maneuver: 'high_g_turn', trace: {} },
    { trace: { time_s: [0, 0.01], gz: [0, 1] } }, { trace: { time_s: [0, 1.0001], gz: [1, 4] } },
    { trace: { time_s: [0, 1, 1], gz: [1, 4, 2] } }, { trace: { time_s: [0, 121], gz: [1, 2] } },
    { trace: { time_s: [0, 1], gz: [1, -16] } }, { trace: { time_s: [0, 1], gz: [1, null] } },
    { maneuver: 'hammerhead', pilot: { who_profile: 7 } }, { maneuver: 'hammerhead', pilot: { agsm_effectiveness: NaN } },
    { maneuver: 'hammerhead', pilot: { who_profile: null, baseline_systolic_bp: 72 } },
    { maneuver: 'hammerhead', research: { delay: 'recovering' } },
    { maneuver: 'hammerhead', research: { delay: 'capped', heart_map_mmhg: {} } },
    { maneuver: 'hammerhead', sampleInterval_ms: 0 },
  ])('rejects an invalid request %#', input => {
    expect(() => simulateCgem(input as CgemInput)).toThrow();
  });
});
