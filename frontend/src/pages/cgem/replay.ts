import { simulateCgem } from '../../calculators/cgem';
import type { CgemInput, CgemPilot, Maneuver, Research } from '../../calculators/cgemInput';
import profiles from '../../calculators/cgemProfiles.json';
import guided from '../../calculators/cgemGuided.json';
import { simulateCgemDynamic, type DynamicOptions } from '../../calculators/cgemDynamic';
import { exposure } from '../../calculators/cgemInput';

declare const __APP_REVISION__: string | undefined;
export const lessons = {
  coordinated_turn: 'Steep turn', loop: 'Inside loop', aileron_roll: 'Aileron roll',
  immelmann: 'Immelmann', split_s: 'Split-S', cuban_eight: 'Cuban eight', push_over: 'Push-over',
};
export const models = { reference: 'FAA CGEM Reference', dynamic: 'CGEM-Dynamic Research',
  measured: 'Measured Physiological Replay' };
export type Overlay = { label: string; run: Run };
export type Advanced = ReturnType<typeof simulateCgemDynamic>;
export const isAdvanced = (run: Run): run is Advanced => 'model_version' in run;

export type Run = ReturnType<typeof simulateCgem>;
export const catalog = (Object.keys(profiles) as Maneuver[])
  .sort((a, b) => profiles[a].name.localeCompare(profiles[b].name, 'en'));
export const labels = { greyout: 'Greyout', blackout: 'Blackout', gloc: 'G-LOC' } as const;
export const endpoints = Object.keys(labels) as (keyof typeof labels)[];

export interface Settings {
  model: keyof typeof models;
  guided: keyof typeof lessons | null;
  dynamic: DynamicOptions;
  paired: string;
  maneuver: Maneuver | 'trace';
  trace: string;
  pilot: Partial<CgemPilot>;
  delay: Research['delay'] | 'reference';
  recovery: number;
  resistance: number | null;
  signed: boolean;
  telemetry: string;
}
export const initial: Settings = {
  model: 'reference', guided: null, dynamic: {}, paired: '',
  maneuver: 'high_g_turn', pilot: { who_profile: 2 }, delay: 'reference',
  recovery: 5, resistance: null, signed: false, telemetry: '',
  trace: 'time_s,gz\n0,1\n1,-1\n3,7\n12,7\n14,1\n30,1',
};

export function parseTrace(csv: string) {
  const time_s: number[] = [], gz: number[] = [];
  const rows = csv.trim().split(/\r?\n/);
  if (rows[0].trim() === 'time_s,gz') rows.shift();
  for (const [index, row] of rows.entries()) {
    const pair = row.split(',').map(value => value.trim());
    if (pair.length !== 2 || pair.some(value => !value || !Number.isFinite(Number(value)))) {
      throw new Error('Enter two numbers per row. Check data row ' + (index + 1) + '.');
    }
    time_s.push(Number(pair[0]));
    gz.push(Number(pair[1]));
  }
  return { time_s, gz };
}

export function request(settings: Settings): CgemInput {
  const { maneuver, pilot, trace, delay, recovery, resistance, signed, telemetry } = settings;
  const flight = settings.guided && guided[settings.guided];
  const input: CgemInput = { pilot, ...(flight ? { trace: { time_s: flight.map((_,i) => i / 100), gz: flight } }
    : maneuver === 'trace' ? { trace: parseTrace(trace) } : { maneuver }) };
  if (settings.model === 'measured' || (settings.model === 'reference' && delay !== 'reference')) {
    const signals = telemetry.trim() ? JSON.parse(telemetry) : {};
    if (!signals || typeof signals !== 'object' || Array.isArray(signals) ||
      Object.keys(signals).some(k => k !== 'oxygen' && k !== 'heart_map_mmhg')) {
      throw new Error('Telemetry accepts only heart_map_mmhg and oxygen.');
    }
    if (settings.model === 'measured') {
      if (!signals.heart_map_mmhg) throw new Error('Supply measured heart_map_mmhg with full time coverage.');
      input.research = { ...signals, delay: 'cumulative' };
    } else if (delay !== 'reference') input.research = { ...signals, delay, signed_hydrostatics: signed,
      ...(delay === 'recovering' ? { recovery_tau_s: recovery } : {}),
      ...(resistance === null ? {} : { resistance_tau_s: resistance }) };
  }
  return input;
}

export function evaluate(settings: Settings) {
  try {
    const input = request(settings);
    const { model, dynamic, guided, paired } = settings;
    const overlays: Overlay[] = [];
    const advanced = model !== 'reference' ? simulateCgemDynamic({ ...input, dynamic }) : undefined;
    const run = advanced ?? simulateCgem(input);
    if (advanced) {
      const protocol = { ...input, research: undefined };
      overlays.push({ label: 'FAA proxy', run: simulateCgem(protocol) });
      if (model === 'measured') {
        overlays.push({ label: 'Predicted', run: simulateCgemDynamic({ ...protocol, dynamic }) });
        if (paired.trim()) {
          const partner = request({ ...settings, telemetry: paired });
          overlays.push({ label: 'Paired MAP', run: simulateCgemDynamic({ ...partner, dynamic }) });
        }
      } else if (input.pilot?.agsm_effectiveness) {
        overlays.push({ label: 'Relaxed', run: simulateCgemDynamic({ ...protocol, dynamic,
          pilot: { ...input.pilot, agsm_effectiveness: 0 } }) });
      }
    }
    return { input, run, overlays, guided, revision: typeof __APP_REVISION__ === 'string' ? __APP_REVISION__ : 'development',
      ramps_g_s_ms: exposure(input).ramps };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Unable to run CGEM.' };
  }
}

export function download(name: string, payload: unknown, format: 'json' | 'svg' | 'csv' = 'json') {
  const contents = format === 'json' ? JSON.stringify(payload) : String(payload);
  const url = URL.createObjectURL(new Blob([contents], { type: { json: 'application/json', csv: 'text/csv', svg: 'image/svg+xml' }[format] }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'cgem-' + name + '.' + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function nearest(run: Run, time: number) {
  let lo = 0, hi = run.samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (run.samples[mid].time_ms < time) lo = mid + 1;
    else hi = mid;
  }
  const before = run.samples[lo - 1], after = run.samples[lo];
  return before && time - before.time_ms < after.time_ms - time ? before : after;
}
