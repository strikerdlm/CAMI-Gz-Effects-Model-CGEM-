import { useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { pilotDefaults, type CgemPilot } from '../../calculators/cgemInput';
import profiles from '../../calculators/cgemProfiles.json';
import { catalog, lessons, models, type Settings } from './replay';

type PilotField = Exclude<keyof CgemPilot, 'who_profile'>;
const custom: [PilotField, string][] = [
  ['height_cm', 'Height (cm)'], ['baseline_systolic_bp', 'Resting systolic (mmHg)'],
  ['baseline_diastolic_bp', 'Resting diastolic (mmHg)'], ['max_systolic_bp', 'Maximum systolic (mmHg)'],
  ['max_diastolic_bp', 'Maximum diastolic (mmHg)'], ['heart_response_tau_s', 'Heart response τ (s)'],
  ['conbank_s', 'Conscious reserve (s)'], ['lifebank_s', 'Life reserve (s)'], ['dehydration_level', 'Dehydration (0–1)'],
];
const other: [PilotField, string][] = [
  ['pbg_max_mmhg', 'Pressure breathing (mmHg)'], ['seat_tilt_deg', 'Seat tilt (°)'],
  ['drug_delay_s', 'Response delay (s)'], ['non_agsm_tensing_limit_mmhg', 'Tensing limit (mmHg)'],
];

function Numeric({ label, value, update }: { label: string; value: number; update: (n: number) => void }) {
  return <label className="cg-field">{label}
    <input type="number" step="any" value={Number.isFinite(value) ? value : ''}
      onChange={e => update(e.target.valueAsNumber)} />
  </label>;
}

function Toggle({ label, on, toggle }: { label: string; on: boolean; toggle: (enabled: boolean) => void }) {
  return <label className="cg-toggle">{label}
    <input type="checkbox" role="switch" checked={on} onChange={e => toggle(e.target.checked)} />
  </label>;
}

interface ControlProps {
  config: Settings;
  update: (change: Partial<Settings>) => void;
  save?: () => void;
  reset: () => void;
}

export function Controls({ config, update, save, reset }: ControlProps) {
  const [expanded, setExpanded] = useState(false);
  const { pilot, delay, maneuver, model, dynamic, guided } = config;
  const setDynamic = (patch: Settings['dynamic']) => update({ dynamic: { ...dynamic, ...patch } });
  const setPilot = (patch: Partial<CgemPilot>) => update({ pilot: { ...pilot, ...patch } });
  const numeric = ([key, label]: [PilotField, string]) =>
    <Numeric key={key} label={label} value={pilot[key] ?? pilotDefaults[key]} update={n => setPilot({ [key]: n })} />;
  const suit = (pilot.gsuit_max_psi ?? 0) !== 0 || (pilot.gsuit_coverage_fraction ?? 0) !== 0, strain = (pilot.agsm_effectiveness ?? 0) !== 0;

  return <aside className="cg-controls" aria-label="Simulation settings">
    <h2><SlidersHorizontal />Simulation</h2>
    <label className="cg-field">Model
      <select aria-label="Model" value={model} onChange={e => update({ model: e.target.value as Settings['model'] })}>
        {Object.entries(models).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    {model === 'measured' && <>
      <label className="cg-field">Heart MAP recording (JSON)
        <textarea rows={5} value={config.telemetry} spellCheck={false}
          placeholder='{"heart_map_mmhg":{"time_s":[…],"values":[…],"max_gap_s":…}}'
          onChange={e => update({ telemetry: e.target.value })} />
        <small>Heart-level mmHg, seconds from trace start. Supply full coverage and a justified gap limit. Countermeasures apply to predictions only.</small>
      </label>
      <label className="cg-field">Paired recording (optional)
        <textarea rows={3} value={config.paired} spellCheck={false} onChange={e => update({ paired: e.target.value })} />
        <small>Use the same exposure and clock. Record the relaxed condition first and AGSM second.</small>
      </label>
    </>}
    <label className="cg-field">Maneuver
      <select aria-label="Maneuver" value={guided ? 'flight/' + guided : maneuver} onChange={e => {
        const id = e.target.value;
        update(id.startsWith('flight/') ? { guided: id.slice(7) as Settings['guided'] }
          : { guided: null, maneuver: id as Settings['maneuver'] });
      }}>
        <option value="trace">Custom Gz trace</option>
        {Object.entries(lessons).map(([id, name]) =>
          <option key={id} value={'flight/' + id}>Extra 300L · {name}</option>)}
        <optgroup label="Catalog · 72 maneuvers">
          {catalog.map(id => <option key={id} value={id}>{profiles[id].name}</option>)}
        </optgroup>
      </select>
    </label>
    {guided && <p className="cg-caption">Default solo simulation · 100 Hz signed Gz · 6-DOF Flight Lab</p>}
    {!guided && maneuver === 'trace' && <label className="cg-field">Time (s), signed Gz (G)
      <textarea rows={7} spellCheck={false} value={config.trace} onChange={e => update({ trace: e.target.value })} />
      <small>One pair per line. Start at 0,1. Linear interpolation up to 120 s and ±15 G.</small>
    </label>}
    <label className="cg-field">Pilot
      <select aria-label="Pilot" value={pilot.who_profile ?? 'custom'} onChange={e => {
        const next = { ...pilot, who_profile: e.target.value === 'custom' ? null : Number(e.target.value) };
        if (next.who_profile !== null) {
          for (const [key] of custom) delete next[key];
          delete next.male;
        }
        update({ pilot: next });
      }}>
        {[1,2,3,4,5,6].map(id => <option value={id} key={id}>Standard {id}</option>)}
        <option value="custom">Custom subject</option>
      </select>
    </label>
    {pilot.who_profile === null && <details open>
      <summary>Subject parameters</summary>
      <label className="cg-field">Sex code
        <select value={pilot.male ?? 1} onChange={e => setPilot({ male: Number(e.target.value) })}>
          <option value={1}>Male</option><option value={0}>Female</option>
        </select>
      </label>
      {custom.map(numeric)}
    </details>}
    <button className="cg-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Hide' : 'Show'} delay & countermeasures <ChevronDown size={16} />
    </button>
    <div className="cg-options" data-expanded={expanded}>
    {model === 'reference' ? <>
    <label className="cg-field">Delay model
      <select aria-label="Delay model" value={delay} onChange={e => update({ delay: e.target.value as Settings['delay'] })}>
        <option value="reference">Reference</option><option value="cumulative">Research · cumulative</option>
        <option value="capped">Research · 5 s cap</option><option value="recovering">Research · recovering</option>
      </select>
    </label>
    {delay === 'recovering' && <Numeric label="Recovery τ (s)" value={config.recovery} update={recovery => update({ recovery })} />}
    {delay !== 'reference' && <details>
      <summary>Research inputs</summary>
      <small>Legacy research equations are active. Choose Reference for FAA arithmetic.</small>
      <Toggle label="Signed hydrostatics" on={config.signed} toggle={signed => update({ signed })} />
      <Toggle label="Resistance lag" on={config.resistance !== null} toggle={on => update({ resistance: on ? 1 : null })} />
      {config.resistance !== null && <Numeric label="Resistance τ (s)" value={config.resistance} update={resistance => update({ resistance })} />}
      <label className="cg-field">Optional telemetry (JSON)
        <textarea spellCheck={false} rows={4} value={config.telemetry} onChange={e => update({ telemetry: e.target.value })} />
        <small>Use heart_map_mmhg or oxygen with full time coverage. See the manual for signal fields.</small>
      </label>
    </details>}
    </> : <details>
      <summary>Circulation & effort</summary>
      {model === 'measured' && <p className="cg-caption">Effort and volume affect the prediction only. Both recorded traces bypass the pump.</p>}
      <label className="cg-field">Venous response
        <select value={dynamic.model ?? 'B'} onChange={e => setDynamic({ model: e.target.value as 'A' | 'B' })}>
          <option value="B">B · Regional</option><option value="A">A · Pooled</option>
        </select>
      </label>
      <Numeric label="Central volume loss (mL)" value={dynamic.volume_loss_ml ?? 0} update={volume_loss_ml => setDynamic({ volume_loss_ml })} />
      <Numeric label="Reflex gain (relative)" value={dynamic.reflex_gain ?? 1} update={reflex_gain => setDynamic({ reflex_gain })} />
      <label className="cg-field">AGSM component
        <select value={dynamic.effort ?? 'combined'} onChange={e => setDynamic({ effort: e.target.value as Settings['dynamic']['effort'] })}>
          <option value="combined">Combined</option><option value="muscle">Muscle</option><option value="respiratory">Respiratory</option>
        </select>
      </label>
      <Numeric label="Start delay (s)" value={dynamic.start_delay_s ?? 0} update={start_delay_s => setDynamic({ start_delay_s })} />
      <Numeric label="Strain (s)" value={dynamic.strain_s ?? 4} update={strain_s => setDynamic({ strain_s })} />
      <Numeric label="Release (s)" value={dynamic.release_s ?? 1} update={release_s => setDynamic({ release_s })} />
      <label className="cg-field">Fatigue half-life (s)
        <input type="number" placeholder="No decay" value={dynamic.fatigue_half_life_s ?? ''}
          onChange={e => {
            const next = { ...dynamic };
            if (!e.target.value) delete next.fatigue_half_life_s;
            else next.fatigue_half_life_s = e.target.valueAsNumber;
            update({ dynamic: next });
          }} />
      </label>
      <small>Enable Straining below. Effort is a scenario scale. Individual responses are unknown.</small>
    </details>}
    <Toggle label="G-suit" on={suit} toggle={on => setPilot({ gsuit_max_psi: on ? 5 : 0, gsuit_coverage_fraction: on ? 0.6 : 0 })} />
    {suit && <>{numeric(['gsuit_max_psi','Suit pressure (psi)'])}{numeric(['gsuit_coverage_fraction','Coverage (0–1)'])}</>}
    <Toggle label="Straining" on={strain} toggle={on => setPilot({ agsm_effectiveness: on ? 0.5 : 0 })} />
    {strain && numeric(['agsm_effectiveness','AGSM effectiveness (0–1)'])}
    <details><summary>Countermeasures & seat</summary>{other.filter(([key]) => model === 'reference' || key !== 'non_agsm_tensing_limit_mmhg').map(numeric)}</details>
    </div>
    {(guided || maneuver !== 'trace') && <button className="cg-trace" onClick={() => update({ maneuver: 'trace', guided: null })}>▸ Custom Gz trace</button>}
    <div className="cg-actions">
      <button className="cg-outline" disabled={!save} onClick={save}>Export JSON</button>
      <button onClick={reset}>Reset</button>
    </div>
  </aside>;
}
