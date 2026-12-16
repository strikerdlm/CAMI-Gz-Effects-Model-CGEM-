import { useState } from 'react';
import { simulateCgem } from '../../calculators/cgem';
import { simulateCgemDynamic } from '../../calculators/cgemDynamic';
import { download, lessons, request, type Settings } from './replay';

function compareSubjects(config: Settings) {
  const { trace, maneuver, pilot } = request({ ...config, model: 'reference', delay: 'reference' });
  return [1,2,3,4,5,6].map(who_profile => {
    const input = { trace, maneuver, pilot: { ...pilot, who_profile }, sampleInterval_ms: 100 };
    const dynamic = simulateCgemDynamic({ ...input, dynamic: config.dynamic });
    const reference = simulateCgem(input);
    return { who_profile, reference, dynamic };
  });
}

export function Batch({ config }: { config: Settings }) {
  const [rows, setRows] = useState<ReturnType<typeof compareSubjects>>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function compare() {
    setBusy(true);
    window.setTimeout(() => {
      try {
        setRows(compareSubjects(config));
        setError('');
      } catch (cause) {
        setError(String(cause));
      } finally { setBusy(false); }
    }, 0);
  }
  return <section className="cg-setup">
    <h2>Compare FAA and Dynamic</h2>
    <p>Six standard subjects · {config.guided ? lessons[config.guided] : config.maneuver} · Replay seat and countermeasures.
      Each row uses the same Gz profile. Recorded MAP is excluded from synthetic comparisons.</p>
    <button className="cg-outline" disabled={busy} onClick={compare}>{busy ? 'Comparing…' : 'Run comparison'}</button>
    {error && <p role="alert">{error}</p>}
    {rows.length > 0 && <>
      <table><caption>Minimum heart pressure (mmHg) · Research only</caption>
        <thead><tr><th>Subject</th><th>FAA proxy</th><th>Dynamic</th><th>Difference</th></tr></thead>
        <tbody>{rows.map(({who_profile,reference,dynamic}) =>
          <tr key={who_profile}><th>{who_profile}</th><td>{reference.min_hlap_1ms_mmHg.toFixed(2)}</td>
            <td>{dynamic.min_hlap_1ms_mmHg.toFixed(2)}</td><td>{(dynamic.min_hlap_1ms_mmHg-reference.min_hlap_1ms_mmHg).toFixed(2)}</td></tr>)}</tbody>
      </table>
      <button className="cg-outline" onClick={() => download('comparison', rows)}>Export comparisons</button>
    </>}
  </section>;
}
