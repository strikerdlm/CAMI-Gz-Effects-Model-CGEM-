import type { CgemSample } from '../../calculators/cgem';
import type { Hemodynamics } from '../../calculators/cgemDynamic';
import type { Advanced, Overlay, Run } from './replay';
import { subject } from '../../calculators/cgemInput';

export type Channel = readonly [string, string, (s: CgemSample) => number];
const field = (key: keyof Hemodynamics, name: string, unit: string): Channel =>
  [name, unit, s => s.hemodynamics?.[key] ?? NaN];

export function channels(run: Run): Record<string, Channel> {
  const state = run.samples[0].hemodynamics;
  if (!state) return {};
  const common = {
    onset: field('onset_g_s', 'Onset rate', 'G/s'),
    delta: field('delta_map_mmHg','Change from start','Δ MAP (mmHg)'),
    carotid: field('carotid_raw_mmHg','Carotid · raw','mmHg'),
    brainPressure: field('brain_raw_mmHg','Brain · raw','mmHg'),
    eye: field('eye_raw_mmHg','Eye · raw','mmHg'),
    venousHead: field('cerebral_venous_raw_mmHg','Brain venous · raw','mmHg'),
    closing: field('closing_mmHg','Cerebral closing pressure','mmHg'),
    flow: field('cerebral_flow_ratio','Cerebral flow index','Ratio'),
    delivery: ['Oxygen delivery index','Ratio',s => (s.hemodynamics?.cerebral_flow_ratio ?? NaN) * s.oxygen_ratio] as Channel,
    retinal: field('ocular_pp_mmHg','Ocular perfusion','mmHg'),
    retinalOuter: field('peripheral_pp_mmHg','Peripheral perfusion','mmHg'),
  };
  if (state.heart_rate_bpm === undefined) return common;
  return { ...common,
    hr: field('heart_rate_bpm','Heart rate','beats/min'),
    stroke: field('stroke_ml','Stroke volume','mL/beat'),
    co: field('cardiac_output_l_min','Cardiac output','L/min'),
    svr: field('svr_mmHg_min_l','Systemic resistance','mmHg·min/L'),
    cbv: field('central_ml','Central blood volume','mL'),
    legs: field('leg_shift_ml','Leg volume shift','mL'),
    abdomen: field('abdominal_shift_ml','Abdominal volume shift','mL'),
    venous: field('venous_return_l_min','Venous return','L/min'),
    cvp: field('cvp_mmHg','Central venous pressure','mmHg'),
    tm: field('transmural_mmHg','Transmural pressure','mmHg'),
    sympathetic: field('sympathetic_mmHg','Sympathetic drive','mmHg equiv.'),
    vagal: field('vagal_withdrawal_mmHg','Vagal withdrawal','mmHg equiv.'),
    strain: field('agsm','AGSM activity','Fraction'),
    itp: field('itp_change_mmHg','Thoracic pressure rise','mmHg'),
    compression: field('compression_mmHg','External compression','mmHg'),
  };
}

export function comparison(overlay: Overlay, track: string, read: Channel[2]) {
  const { run } = overlay;
  const baseline = subject(run.pilot).rest;
  const data = run.samples.map(s => [s.time_ms / 1000,
    track === 'delta' && !s.hemodynamics ? s.hlap_mmHg - baseline : read(s)]);
  return { label: overlay.label, data };
}

/** Long format keeps the original sample and transition clocks per series.
 * Each first row carries a JSON receipt, quoted according to RFC 4180. */
export function samplesCSV(run: Advanced, overlays: Overlay[]) {
  const keys = Array.from(new Set([run,...overlays.map(o => o.run)]
    .flatMap(r => Object.keys(r.samples[0].hemodynamics ?? {})))) as (keyof Hemodynamics)[];
  const rows = [['series','time_ms','requested_gz','hlap_mmHg','cpp_mmHg','oxygen_ratio','reserve_s',
    'greyout','blackout','gloc',...keys.filter(k => k !== 'cpp_mmHg'),'receipt_json'].join(',')];
  for (const item of [{ label: run.mode, run }, ...overlays]) {
    const { samples, ...receipt } = item.run;
    for (const [i, s] of samples.entries()) {
      const meta = i ? '' : '"' + JSON.stringify({ ...receipt, trace: run.input.trace,
        maneuver: run.input.maneuver, application_revision: run.source_revision }).replaceAll('"','""') + '"';
      rows.push([item.label,s.time_ms,s.requested_gz,s.hlap_mmHg,s.cpp_mmHg,s.oxygen_ratio,s.gloc.reserve_s,
        s.greyout.counter%2,s.blackout.counter%2,s.gloc.counter%2,
        ...keys.filter(k => k !== 'cpp_mmHg').map(k=>s.hemodynamics?.[k]),meta].join(','));
    }
  }
  return rows.join('\r\n');
}
