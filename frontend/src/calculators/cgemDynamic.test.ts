// @vitest-environment node
import { describe, expect, test } from 'vitest';
import { gradient, simulateCgemDynamic as run, type DynamicOptions } from './cgemDynamic';
import { simulateCgem } from './cgem';
import guided from './cgemGuided.json';

const pulse = { time_s: [0,2,32,34,90], gz: [1,3,3,1,1] };
const standard = { who_profile: 2, seat_tilt_deg: 23 };
const at = (input: ReturnType<typeof run>, ms: number) => input.samples.find(s => s.time_ms === ms)!.hemodynamics!;

// Dense millisecond comparisons run multiple full exposures per case.
describe('dynamic research model', { timeout: 30_000 }, () => {
  test.each([1,2,3,4,5,6])('equilibrium and flow consistency for subject %i', who_profile => {
    const sim = run({ trace: {time_s:[0,30],gz:[1,1]}, pilot:{who_profile} });
    expect(sim.min_hlap_1ms_mmHg).toBeCloseTo(sim.baseline_mmHg, 8);
    const v = at(sim, 30000);
    expect(v.heart_map_mmHg).toBeCloseTo(sim.baseline_mmHg, 8);
    expect(v.cardiac_output_l_min).toBeCloseTo(v.heart_rate_bpm! * v.stroke_ml! / 1000, 9);
    expect(v.heart_map_mmHg - v.cvp_mmHg!).toBeCloseTo(v.svr_mmHg_min_l! * v.cardiac_output_l_min!, 8);
    expect(v.venous_return_l_min).toBeCloseTo(v.cardiac_output_l_min!, 8);
    expect(sim.decision_eligible).toBe(false);
    expect(sim.summary.max_volume_error_ml).toBeLessThan(1e-6);
  });

  test.each([
    [0, 1], [-3, 2], [4, 20], [7, .05], [15, .001], [-15, .001],
  ])('stable for signed %i G and %f s ramp, repeat and unload', (g, end) => {
    const trace = {time_s:[0,end,21,21.001,25,26,59,60,120],gz:[1,g,g,1,-1,5,5,1,1]};
    const sim = run({ trace, sampleInterval_ms: 100, dynamic: {volume_loss_ml:250} });
    expect(sim.summary.max_volume_error_ml).toBeLessThan(1e-6);
    for (const s of sim.samples) {
      const v = s.hemodynamics!;
      expect(Object.values(v).every(Number.isFinite)).toBe(true);
      expect(v.arterial_ml! + v.central_ml! + v.venous_ml!).toBeCloseTo(4750, 6);
      expect(v.venous_return_l_min).toBeGreaterThanOrEqual(0);
      expect(v.cpp_mmHg).toBeGreaterThanOrEqual(0);
    }
  });
  test('signed pressure, radial integral and zero-load gradient', () => {
    expect(gradient(30, 1, 1060)).toBeCloseTo(-23.39, 1);
    expect(gradient(30,-1,1060)).toBe(-gradient(30,1,1060));
    expect(gradient(30,1,1060,1.5)).toBeCloseTo(gradient(30,1,1060)*.9,8);
    const sim = run({trace:{time_s:[0,1,2,3],gz:[1,0,-2,10]}});
    expect(at(sim,1000).brain_raw_mmHg).toBe(at(sim,1000).heart_map_mmHg);
    expect(at(sim,2000).brain_raw_mmHg).toBeGreaterThan(at(sim,2000).heart_map_mmHg);
    expect(at(sim,3000).brain_raw_mmHg).toBeLessThan(0);
    expect(at(sim,3000).cpp_mmHg).toBe(0);
    const inverted = at(sim,2000);
    expect(inverted.closing_mmHg).toBe(inverted.cerebral_venous_raw_mmHg);
    expect(inverted.cpp_mmHg).toBeCloseTo(inverted.heart_map_mmHg - inverted.cvp_mmHg!, 6);
    expect(inverted.ocular_pp_mmHg).toBeCloseTo(inverted.eye_raw_mmHg - inverted.iop_mmHg, 6);
  });
  test('frozen Python parity, nadir and return, including unsuccessful second window', () => {
    for (const substeps of [1,2,4] as const) {
      const sim = run({trace:pulse,pilot:standard,dynamic:{substeps},sampleInterval_ms:1});
      for (const [start, python] of [[1850,-5.799121315],[6850,4.155270558]]) {
        const rows = sim.samples.slice(start-1, start+4999);
        const mean = rows.reduce((a,b)=>a+b.hlap_mmHg,0)/5000;
        expect(Math.abs(mean - sim.baseline_mmHg - python)).toBeLessThan(.01);
      }
      expect(sim.summary.recovery_ms!).toBeGreaterThan(sim.summary.nadir_ms);
      expect(sim.samples.at(-1)!.hlap_mmHg).toBeCloseTo(100, 0);
    }
    expect(simulateCgem({trace:pulse,pilot:standard}).min_hlap_1ms_mmHg).toBe(100);
  });
  test('effort, release, fatigue and external timing remain distinguishable', () => {
    const pilot = { ...standard, agsm_effectiveness:.5 };
    const trial = (dynamic: DynamicOptions) => run({trace:pulse,pilot,dynamic,sampleInterval_ms:100});
    const both = trial({start_delay_s:1, fatigue_half_life_s:4});
    expect(at(both,1000).agsm).toBe(0);
    expect(at(both,2000).itp_change_mmHg).toBeGreaterThan(0);
    expect(at(both,6000).agsm).toBe(0);
    expect(at(both,7000).agsm).toBeLessThan(at(both,2000).agsm!);
    expect(at(trial({effort:'muscle'}),2000).itp_change_mmHg).toBe(0);
    expect(at(trial({effort:'respiratory'}),2000).compression_mmHg).toBe(0);
    const commanded = trial({activation:{ time_s:[0,90], values:[.4,.4] }});
    expect(at(commanded,90000).agsm).toBeCloseTo(.2);
    const supported = run({trace:pulse,pilot:{pbg_max_mmhg:30,gsuit_max_psi:4,gsuit_coverage_fraction:.6}});
    expect(at(supported,2000).itp_change_mmHg).toBeGreaterThan(0);
    expect(at(supported,2000).compression_mmHg).toBeGreaterThan(0);
  });
  test('measured pressure takes precedence at every effort without pump estimates', () => {
    const research = { delay:'cumulative' as const, heart_map_mmhg:{time_s:[0,90],values:[85,100]} };
    const relaxed = run({trace:pulse,research});
    const active = run({trace:pulse,research,pilot:{agsm_effectiveness:1,pbg_max_mmhg:50,gsuit_max_psi:5,gsuit_coverage_fraction:.6}});
    expect(active.samples).toEqual(relaxed.samples);
    expect(at(active,30000).heart_map_mmHg).toBe(90);
    expect(at(active,30000).heart_rate_bpm).toBeUndefined();
    expect(active.summary.max_volume_error_ml).toBeNull();
    expect(() => run({trace:pulse,research:{...research,heart_map_mmhg:{...research.heart_map_mmhg,max_gap_s:1}}})).toThrow(/gap/);
  });
  test.each([{substeps:0},{effort:'unknown'},{reflex_gain: NaN},{blood_density_kg_m3:-1},
    {volume_loss_ml:1000},{strain_s:0},{activation:{time_s:[0,90],values:[0,1.1]}}])('rejects invalid input %j', dynamic => {
    expect(() => run({trace:pulse,dynamic:dynamic as DynamicOptions})).toThrow();
  });
  test('all default guided profiles share the simulator clock and stable endpoint', () => {
    expect(Object.keys(guided)).toHaveLength(7);
    for (const gz of Object.values(guided)) {
      const sim = run({trace:{time_s:gz.map((_,i)=>i/100),gz}});
      expect(sim.duration_s).toBe((gz.length-1)/100);
      expect(sim.summary.max_volume_error_ml).toBeLessThan(1e-6);
    }
  });
});
