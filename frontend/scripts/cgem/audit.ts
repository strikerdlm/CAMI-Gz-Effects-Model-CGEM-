/** Run from frontend. Group observations never enter either simulation. */
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { simulateCgem } from '../../src/calculators/cgem';
import { simulateCgemDynamic, type DynamicOptions } from '../../src/calculators/cgemDynamic';
import { pilotConfig, subject, type CgemInput, type Maneuver } from '../../src/calculators/cgemInput';
import profiles from '../../src/calculators/cgemProfiles.json';
import guided from '../../src/calculators/cgemGuided.json';

const trace = { time_s: [0, 30, 32, 62], gz: [1, 1, 3, 3] };
const challenge = { trace, pilot: { who_profile: 2, seat_tilt_deg: 23 }, sampleInterval_ms: 1 };
const experiments: Record<string, DynamicOptions> = {
  A: { model: 'A' }, B: {}, half_step: { substeps: 2 }, quarter_step: { substeps: 4 },
  open_loop: { reflex_gain: 0 }, low_gain: { reflex_gain: 0.75 }, high_gain: { reflex_gain: 1.25 },
  loss250: { volume_loss_ml: 250 }, water: { blood_density_kg_m3: 1000 },
  effort: {}, muscle: { effort: 'muscle' }, respiratory: { effort: 'respiratory' },
};
function compare() {
  const report: Record<string, unknown> = {};
  const curves: Record<string, number[]> = {};
  for (const id of ['FAA', ...Object.keys(experiments)]) {
    const pilot = { ...challenge.pilot, agsm_effectiveness: ['effort','muscle','respiratory'].includes(id) ? 0.5 : 0 };
    const run = id === 'FAA' ? simulateCgem(challenge)
      : simulateCgemDynamic({ ...challenge, pilot, dynamic: experiments[id] });
    const series = run.samples.map(s => s.hlap_mmHg);
    const mean = (ms: number, n: number) => series.slice(ms-1, ms-1+n).reduce((a,b) => a+b,0) / n;
    const base = mean(1, 29999); // sample at 0 is implicit, ramp begins at 30 s
    const windows = (ms: number) => [0,5000,10000,15000].map(d => mean(ms + d, 5000) - base);
    const values = windows(31850);
    const observed = [-11, -13];
    const error = observed.map((y,i) => values[i] - y);
    const range = series.slice(31849,51849);
    const nadir = Math.min(...range);
    report[id] = { baseline: base, windows: values, endRamp: windows(32000),
      error, relativePercent: error.map((x,i) => 100*x / Math.abs(observed[i])),
      mae: (Math.abs(error[0])+Math.abs(error[1]))/2, rmse: Math.hypot(...error)/Math.SQRT2,
      bias: (error[0]+error[1])/2, direction: values.slice(0,2).filter(v=>v<0).length,
      at10: range[10000] - base, at15: range[15000] - base,
      nadir: nadir-base, nadir_s: range.indexOf(nadir)/1000,
      deficit: range.reduce((a,p) => a + Math.max(0,base-p),0)/1000,
      recovery_s: range.findIndex((p,i) => i>range.indexOf(nadir) && p>=base) < 0 || nadir >= base ? null
        : range.findIndex((p,i) => i>range.indexOf(nadir) && p>=base)/1000 };
    curves[id] = series.filter((_, i) => i % 50 === 49).map(x => x - base);
    console.log(id, values.map(x=>x.toFixed(3)), 'nadir', (nadir-base).toFixed(2));
  }
  return { report, curves };
}
function matrix() {
  const trials: [string,CgemInput][] = (Object.keys(profiles) as Maneuver[]).map(maneuver => [maneuver, { maneuver }]);
  for (const [id,gz] of Object.entries(guided)) trials.push(['guided/'+id, {trace:{time_s:gz.map((_,i)=>i/100),gz}}]);
  if (trials.length !== 79) throw Error('Incomplete catalog');
  const suit = { gsuit_max_psi: 5, gsuit_coverage_fraction: 0.6 };
  const breath = { pbg_max_mmhg: 30 };
  const conditions = { relaxed: {}, partial: { agsm_effectiveness: 0.5 }, full: { agsm_effectiveness: 1 },
    suit, breath, combined: { ...suit, ...breath, agsm_effectiveness: 0.5 } };
  const results = [];
  for (const engine of ['FAA','A','B'] as const) {
    const start = performance.now();
    let balance = 0, total = 0, steps = 0;
    const below: Record<string,number> = {}, exceptions = [];
    const digest = createHash('sha256');
    for (const [name, protocol] of trials) {
      for (let who_profile=1; who_profile<=6; who_profile++) {
        for (const [condition, gear] of Object.entries(conditions)) {
          if (engine !== 'B' && ['suit','breath','combined'].includes(condition)) continue;
          const pilot = { who_profile, ...gear };
          const input = { ...protocol, pilot, sampleInterval_ms: 120000 };
          const dynamic = engine === 'FAA' ? undefined : simulateCgemDynamic({ ...input, dynamic: { model: engine } });
          const run = dynamic ?? simulateCgem(input);
          const rest = subject(pilotConfig(pilot)).rest;
          const min = run.min_hlap_1ms_mmHg;
          if (!Number.isFinite(min + run.min_reserve_1ms_s) || run.decision_eligible) throw Error(name);
          digest.update(JSON.stringify([name,who_profile,condition,min,run.min_reserve_1ms_s,run.transitions]) + '\n');
          if (dynamic) balance = Math.max(balance, dynamic.summary.max_volume_error_ml!);
          below[condition] = (below[condition] ?? 0) + Number(min < rest - 1e-8);
          if (condition === 'relaxed' && engine === 'FAA' && min < rest) exceptions.push({ name, who_profile, min });
          steps += Math.round(1000 * run.duration_s);
          total++;
        }
      }
    }
    const row = { engine, total, steps, below, exceptions, balance, sha256: digest.digest('hex'), elapsed_s: (performance.now()-start)/1000,
      processPeakKiB: process.resourceUsage().maxRSS };
    console.log(row);
    results.push(row);
  }
  return results;
}

const target = process.argv[2];
if (!target) throw Error('Supply output JSON path');
const data = compare();
writeFileSync(target, JSON.stringify(data));
if (!process.argv.includes('--quick')) writeFileSync(target, JSON.stringify({ ...data, matrix: matrix() }));
