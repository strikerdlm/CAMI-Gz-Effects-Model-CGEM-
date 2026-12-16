import { useLayoutEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { Controls } from './Controls';
import { Telemetry } from './Telemetry';
import { Batch } from './Batch';
import { catalog, download, evaluate, initial, lessons, type Settings } from './replay';
import './cgem.css';

export interface FlightReplay {
  trace: string;
  scenario: string;
  version: string;
  sha256: string;
  subject: number;
  effort: number;
}

function startingSettings(params: URLSearchParams, flight?: FlightReplay): Settings {
  if (flight) return {
    ...initial, model: 'dynamic', maneuver: 'trace', trace: flight.trace,
    pilot: { who_profile: flight.subject, agsm_effectiveness: flight.effort },
  };
  const id = params.get('id');
  const lesson = params.get('lesson');
  return {
    ...initial, maneuver: catalog.find(m => m === id) ?? initial.maneuver,
    guided: lesson && Object.hasOwn(lessons, lesson) ? lesson as Settings['guided'] : null,
  };
}

export default function CgemPage() {
  const [params] = useSearchParams();
  // Only a synthetic aircraft trace crosses routes. Imported recordings stay in this page.
  const location = useLocation();
  const flight = location.state?.flight as FlightReplay | undefined;
  // The Flight lab comparison link sits below the aircraft and playback panels.
  useLayoutEffect(() => {
    if (flight) document.scrollingElement?.scrollTo?.(0, 0);
  }, [flight]);
  const [batch, setBatch] = useState(params.get('view') === 'batch');
  const [config, setConfig] = useState(() => startingSettings(params, flight));
  const [revision, setRevision] = useState(0);
  const result = useMemo(() => evaluate(config), [config]);
  const source = flight && !config.guided && config.maneuver === 'trace' && config.trace === flight.trace
    ? { scenario: flight.scenario, model: flight.version, trace_sha256: flight.sha256 } : undefined;
  function change(next: Settings) {
    setConfig(next);
    setRevision(v => v + 1);
  }
  return <div className="cg">
    <header className="cg-banner">
      <h1>Cardiovascular replay</h1>
      <p>Signed Gz · FAA reference and experimental physiology · Research and education only</p>
    </header>
    <nav aria-label="Replay views">
      <button aria-pressed={!batch} onClick={() => setBatch(false)}>Time series</button>
      <button aria-pressed={batch} onClick={() => setBatch(true)}>Compare six subjects</button>
      <Link to={config.guided ? '/simulator?lesson=' + config.guided : '/simulator'}>Flight lab <ArrowUpRight size={15}/></Link>
    </nav>
    {source && <p className="cg-bridge">Submitted flight · {source.scenario} · {source.model} · Trace {source.trace_sha256.slice(0,16)}</p>}
    {batch ? <Batch config={config} /> : <div className="cg-workspace">
      <Controls config={config} update={patch => change({ ...config, ...patch })} reset={() => change(initial)}
        save={result.run ? () => download(config.guided ?? config.maneuver, { ...result, flight: source }) : undefined} />
      {result.run ? <Telemetry key={revision} run={result.run} input={result.input} overlays={result.overlays} guided={config.guided} />
        : <div className="cg-setup"><h2>Check simulation inputs</h2><p role="alert">{result.error}</p></div>}
    </div>}
  </div>;
}
