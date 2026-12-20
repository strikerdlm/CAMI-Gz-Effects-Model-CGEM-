import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import type { ECharts, EChartsOption } from 'echarts';
import { ChartNoAxesCombined, Pause, Play, Table2 } from 'lucide-react';
import { download, endpoints, labels, nearest, isAdvanced, type Advanced, type Overlay, type Run, type Settings } from './replay';
import { channels, comparison, samplesCSV, type Channel } from './channels';
import type { CgemSample } from '../../calculators/cgem';
import type { CgemInput } from '../../calculators/cgemInput';
import { exposure } from '../../calculators/cgemInput';

const GuidedCockpit = lazy(() => import('./GuidedCockpit'));
const physiology = '#25ceec';
const pairedColor = '#8ace75';

function sourceMarkers(run: Run, name: string, symbol: 'circle' | 'diamond', color: string) {
  if (!isAdvanced(run) || run.mode !== 'measured') return [];
  const signal = run.input.research?.heart_map_mmhg;
  if (!signal) return [];
  const data = signal.time_s.flatMap((t, i) =>
    t >= 0 && t <= run.duration_s ? [[t, signal.values[i]]] : []);
  return data.length ? [{ name, symbol, color, data }] : [];
}

function replayLabel(track: string, paired = false) {
  if (track === 'heart') return paired ? 'Paired MAP replay · sampled' : 'Heart MAP replay · sampled';
  if (track === 'delta') return paired ? 'Paired MAP change · derived' : 'MAP change · derived';
  return paired ? 'Modeled from paired MAP' : 'Modeled from supplied MAP';
}

const standard = {
  gz: ['Gz profile', 'Gz (G)', (s: CgemSample) => s.requested_gz],
  heart: ['Heart pressure', 'HLAP (mmHg)', (s: CgemSample) => s.hlap_mmHg],
  perfusion: ['Perfusion pressure', 'CPP (mmHg)', (s: CgemSample) => s.cpp_mmHg],
  reserve: ['Consciousness reserve', 'Reserve (s)', (s: CgemSample) => s.gloc.reserve_s],
  brain: ['Cerebral flow', 'Flow (dL/min)', (s: CgemSample) => s.gloc.flow_dl_min],
  peripheral: ['Peripheral flow', 'Flow (dL/min)', (s: CgemSample) => s.greyout.flow_dl_min],
  central: ['Central flow', 'Flow (dL/min)', (s: CgemSample) => s.blackout.flow_dl_min],
  oxygen: ['Oxygen ratio', 'Ratio', (s: CgemSample) => s.oxygen_ratio],
} as const;

// Include every corner of the original profile, even a 1 ms step between display samples.
function waveform(input: CgemInput) {
  let t = 0, g = 1;
  return [[0, 1], ...exposure(input).ramps.map(([rate, ms]) => {
    t += ms;
    g += rate * ms / 1000;
    return [t / 1000, Number(g.toFixed(8))];
  })];
}

function plot(data: number[][], track: string, duration: number, unit: string, seriesName: string,
  lines: ReturnType<typeof comparison>[], markers: ReturnType<typeof sourceMarkers>, advanced?: Advanced) {
  let high = 0, low = 0;
  for (const line of [data,...lines.map(l => l.data),...markers.map(m => m.data)]) for (const [, value] of line) {
    high = Math.max(high, value);
    low = Math.min(low, value);
  }
  const spacing = (high - low || 1) / 6;
  const scale = 10 ** Math.floor(Math.log10(spacing));
  const interval = scale * ([1, 2, 2.5, 5, 10].find(step => scale * step >= spacing) ?? 10);
  const min = Math.floor(low / interval) * interval;
  const max = Math.max(Math.ceil(high / interval) * interval, min + interval);
  const style = { color: '#c7d6eb', fontSize: 12 };
  const axis = { type: 'value', nameLocation: 'middle', axisLabel: style, nameTextStyle: style,
    axisLine: { show: true, onZero: false, lineStyle: { color: '#88a3bb' } },
    splitLine: { lineStyle: { color: '#193950' } } } as const;
  const option: EChartsOption = {
    textStyle: { fontFamily: 'IBM Plex Sans, sans-serif' },
    legend: { show: false }, title: { show: false }, aria: { enabled: true }, animation: false,
    backgroundColor: '#030f20',
    grid: { left: 64, top: 15, bottom: 48, right: 23, containLabel: false },
    tooltip: { trigger: 'axis', confine: true, valueFormatter: v => Number(v).toFixed(3) },
    xAxis: { ...axis, name: 'Time (s)', nameGap: 31, min: 0, max: duration, splitNumber: 6,
      axisLabel: { ...style, hideOverlap: true } },
    yAxis: { ...axis, name: unit, nameGap: 44, min, max, interval },
    series: [{ type: 'line', name: seriesName, data, smooth: false, showSymbol: false,
      markLine: advanced ? { silent: true, symbol: 'none', label: { show: false },
        data: [...advanced.transitions.map(t => ({ xAxis: t.time_ms / 1000, lineStyle: { color: t.impaired ? '#e08e73' : '#81cfa2' } })),
          ...(['heart','delta'].includes(track) ? [advanced.summary.nadir_ms, advanced.summary.recovery_ms]
            .filter(t => t != null).map(t => ({ xAxis: t / 1000, lineStyle: { color: '#b5c9df' } })) : [])] } : undefined,
      lineStyle: { width: 2.5 }, itemStyle: { color: track === 'gz' ? '#25f4ed' : physiology },
      areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [
        { offset: 0, color: 'rgba(30,211,219,.4)' }, { offset: 1, color: 'rgba(30,211,219,.02)' },
      ] } } }, ...lines.map((line, i) => ({ type: 'line' as const, name: line.label, data: line.data,
        showSymbol: false, lineStyle: { width: 2, type: i === 0 ? 'dashed' as const : 'solid' as const },
        itemStyle: { color: ['#ffbd78','#bba6ff',pairedColor][i] } })),
      ...markers.map(marker => ({ type: 'scatter' as const, name: marker.name, data: marker.data, symbol: marker.symbol,
        symbolSize: 8, z: 10, itemStyle: { color: marker.color, borderColor: '#030f20', borderWidth: 1, opacity: 1 },
        tooltip: { trigger: 'item' as const, formatter: (params: unknown) => {
          const [t, value] = (params as { value: number[] }).value;
          return marker.name + '<br/>' + t + ' s · ' + value + ' mmHg';
        } },
      }))],
  };
  return { option, min, max };
}

function Timeline({ run, seek }: { run: Run; seek: (time: number) => void }) {
  const cell = (ms?: number) => ms === undefined ? <span aria-label="Not observed">—</span>
    : <button onClick={() => seek(ms)} title="Jump to sample">{(ms / 1000).toFixed(3)}</button>;
  return <>
    <h2><Table2 />Event timeline</h2>
    <table><thead><tr><th>Event</th><th>Loss (s)</th><th>Return (s)</th></tr></thead>
      <tbody>{endpoints.flatMap(key => {
        const events = run.transitions.filter(t => t.endpoint === key);
        return Array.from({ length: Math.max(1, Math.ceil(events.length / 2)) }, (_, i) =>
          <tr key={key + i}><th scope="row">{labels[key]}{i ? ' · ' + (i + 1) : ''}</th>
            <td>{cell(events[2 * i]?.time_ms)}</td><td>{cell(events[2 * i + 1]?.time_ms)}</td></tr>);
      })}</tbody>
    </table>
    <p className="cg-caption">Select a time to inspect that sample. A dash means the transition was not observed during this run.</p>
  </>;
}

export function Telemetry({ run, input, overlays, guided }: {
  run: Run | Advanced; input: CgemInput; overlays: Overlay[]; guided: Settings['guided'];
}) {
  const [cockpit, setCockpit] = useState(false);
  const advanced = 'model_version' in run ? run : undefined;
  const tracks: Record<string, Channel> = useMemo(() => ({ ...standard, ...channels(run),
    ...(advanced ? { heart: ['Heart MAP', 'MAP (mmHg)', standard.heart[2]] as const } : {}),
  }), [run, advanced]);
  const plotBox = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<ECharts | null>(null);
  useEffect(() => {
    if (!chart || !plotBox.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (!chart.isDisposed()) chart.resize({ width: 'auto', height: 'auto' });
    });
    observer.observe(plotBox.current);
    return () => observer.disconnect();
  }, [chart]);
  const last = run.samples.at(-1)!.time_ms;
  const [time, setTime] = useState(Math.max(1, Math.round(0.4 * last)));
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [track, setTrack] = useState(advanced ? 'heart' : 'gz');
  const sample = nearest(run, time);
  const [name, unit, read] = tracks[track];
  const seriesName = ['gz','onset'].includes(track) ? 'Exposure' : advanced?.mode === 'measured'
    ? replayLabel(track) : advanced ? 'Dynamic' : name;
  const lines = useMemo(() => track === 'gz' || track === 'onset' ? [] : overlays.map(o => comparison(
    isAdvanced(o.run) && o.run.mode === 'measured' ? { ...o, label: replayLabel(track, true) } : o, track, read))
    .filter(line => line.data.every(pair => Number.isFinite(pair[1]))), [overlays, track, read]);
  const markers = useMemo(() => track === 'heart' ? [
    ...sourceMarkers(run, 'Supplied primary MAP · circle', 'circle', physiology),
    ...overlays.flatMap(o => sourceMarkers(o.run, 'Supplied paired MAP · diamond', 'diamond', pairedColor)),
  ] : [], [track, run, overlays]);
  const { option, min, max } = useMemo(() => plot(track === 'gz' ? waveform(input)
    : run.samples.map(s => [s.time_ms / 1000, read(s)]), track, run.duration_s, unit, seriesName, lines, markers, advanced),
    [input, run, track, read, unit, seriesName, lines, markers, advanced]);

  useEffect(() => {
    if (!playing) return;
    let start = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const step = (now - start) * speed;
      start = now;
      setTime(t => Math.min(last, t + step));
    }, 40);
    return () => window.clearInterval(timer);
  }, [speed, playing, last]);
  if (playing && time >= last) setPlaying(false);

  function seek(ms: number) {
    setPlaying(false);
    setTime(ms);
  }
  const impaired = (key: keyof typeof labels) => sample[key].counter % 2 === 1;
  const state = impaired('gloc') ? 'G-LOC' : impaired('blackout') ? 'Blackout' : impaired('greyout') ? 'Greyout' : 'Normal';
  const progress = (100 * sample.time_ms / last) + '%';
  return <section className="cg-data" aria-label="Simulation results">
    <div className="cg-plot-heading">
      <h2><ChartNoAxesCombined /><select aria-label="Plot channel" value={track}
        onChange={e => setTrack(e.target.value)}>
        {Object.entries(tracks).map(([key, [title]]) => <option key={key} value={key}>{title}</option>)}
      </select></h2>
      <strong>{sample.requested_gz >= 0 ? '+' : ''}{sample.requested_gz.toFixed(2)} G</strong>
    </div>
    {advanced && <div className="cg-legend">
      <span>{seriesName} · {read(sample).toFixed(2)} {unit}</span>
      {lines.map(line => <span key={line.label}>{line.label}</span>)}
      {markers.map(marker => <span key={marker.name} style={{ color: marker.color }}>
        {marker.symbol === 'circle' ? '●' : '◆'} {marker.name}
      </span>)}
    </div>}
    {advanced?.mode === 'measured' && track === 'heart' && <p className="cg-caption">
      Markers use the supplied times and values. Lines and the replay cursor use emitted samples
      (interpolated between supplied points). The cursor snaps to the nearest emitted sample.
    </p>}
    <div className="cg-plot" ref={plotBox} aria-label={name}>
      <ReactECharts option={option} opts={{ renderer: 'svg' }} onChartReady={setChart} autoResize={false} notMerge style={{ height: '100%' }} />
      <div className="cg-line-box" aria-hidden="true"><i style={{ left: progress }}><span style={{ top: (100 * (max - read(sample)) / (max - min)) + '%' }} /></i></div>
    </div>
    <div className="cg-player">
      <button className="cg-play" aria-label={playing ? 'Pause' : 'Play'} disabled={last <= 1}
        onClick={() => { if (time >= last) setTime(1); setPlaying(!playing); }}>
        {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </button>
      <input aria-label="Replay time in milliseconds" type="range" min={1} max={last} value={sample.time_ms}
        onChange={e => seek(e.target.valueAsNumber)} />
      <output>{(sample.time_ms / 1000).toFixed(3)} / {run.duration_s.toFixed(3)} s</output>
      <select aria-label="Playback speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
        {[0.25, 0.5, 1, 2, 4].map(v => <option key={v} value={v}>{v}×</option>)}
      </select>
    </div>
    {guided && <details className="cg-detail" onToggle={e => setCockpit(e.currentTarget.open)}>
      <summary>3D cockpit · synchronized instruments</summary>
      {cockpit && <Suspense fallback={<p>Loading instruments…</p>}>
        <GuidedCockpit lesson={guided} ms={sample.time_ms} pressure={sample.hlap_mmHg} />
      </Suspense>}
    </details>}
    {advanced && <div className="cg-comparison">
      <button onClick={() => seek(advanced.summary.nadir_ms)}>Nadir · {run.min_hlap_1ms_mmHg.toFixed(1)} mmHg at {(advanced.summary.nadir_ms/1000).toFixed(3)} s</button>
      {advanced.summary.recovery_ms !== null && <button onClick={() => seek(advanced.summary.recovery_ms!)}>Baseline crossing · {(advanced.summary.recovery_ms/1000).toFixed(3)} s</button>}
      <button onClick={() => download('samples', samplesCSV(advanced,overlays),'csv')}>Export CSV</button>
      <button disabled={!chart} onClick={() => {
        if (!chart) return;
        const svg = new DOMParser().parseFromString(chart.renderToSVGString(), 'image/svg+xml').documentElement;
        const entries = [
          { label: seriesName + ' · ' + name, color: track === 'gz' ? '#25f4ed' : physiology },
          ...lines.map((line, i) => ({ label: line.label, color: ['#ffbd78','#bba6ff',pairedColor][i] })),
          ...markers.map(marker => ({ label: marker.name, color: marker.color })),
        ];
        const width = chart.getWidth(), height = chart.getHeight(), extra = 26 * entries.length;
        svg.setAttribute('height', String(height + extra));
        svg.setAttribute('viewBox', [0,0,width,height + extra].join(' '));
        const footer = document.createElementNS('http://www.w3.org/2000/svg','rect');
        for (const [k,v] of Object.entries({ x:0, y:height, width, height:extra, fill:'#030f20' })) footer.setAttribute(k,String(v));
        svg.appendChild(footer);
        entries.forEach(({ label, color },i) => {
          const text = document.createElementNS('http://www.w3.org/2000/svg','text');
          text.setAttribute('x','15');
          text.setAttribute('y',String(height + i * 26 + 17));
          text.setAttribute('font-size','12');
          text.setAttribute('font-family','sans-serif');
          text.setAttribute('fill',color);
          text.textContent = label;
          svg.appendChild(text);
        });
        download(track,new XMLSerializer().serializeToString(svg),'svg');
      }}>Export SVG</button>
    </div>}
    <dl className="cg-stats">
      <div><dt>{advanced?.mode === 'measured' ? 'Replay heart MAP (mmHg)' : 'Heart pressure (mmHg)'}</dt><dd>{sample.hlap_mmHg.toFixed(1)}</dd></div>
      <div><dt>Reserve (s)</dt><dd>{sample.gloc.reserve_s.toFixed(3)}</dd></div>
      <div><dt>Vision / state</dt><dd className={state === 'Normal' ? '' : 'cg-impaired'}>{state}</dd></div>
    </dl>
    {advanced && <>
      <p className="cg-caption">Research only · {advanced.mode === 'measured' ? 'Supplied heart MAP drives modeled perfusion' : 'Model ' + advanced.parameters.model} · {advanced.model_version}.
        Raw pressures are hydrostatic extrapolations. ICP and IOP are fixed at {advanced.constants.icp} and {advanced.constants.iop} mmHg.
        Vertical lines mark modeled events and pressure landmarks. Oxygen delivery index = flow index × oxygen ratio.</p>
      <table><thead><tr><th>Same exposure</th><th>Heart (mmHg)</th><th>Modeled CPP (mmHg)</th></tr></thead>
        <tbody>{[{ label: advanced.mode === 'measured' ? 'Heart MAP replay' : 'Dynamic', run }, ...overlays].map(item => {
          const row = nearest(item.run, sample.time_ms);
          return <tr key={item.label}><th>{isAdvanced(item.run) && item.run.mode === 'measured' && item.run !== run ? 'Paired MAP replay' : item.label}</th><td>{row.hlap_mmHg.toFixed(1)}</td><td>{row.cpp_mmHg.toFixed(1)}</td></tr>;
        })}</tbody></table>
    </>}
    <Timeline run={run} seek={seek} />
    <details className="cg-detail">
      <summary>Exposure & sample details</summary>
      <p>{run.profile} · {run.input_kind} · {run.engine}</p>
      <p>Requested Gz {run.exposure.g_min.toFixed(2)} to {run.exposure.g_max.toFixed(2)} G ·
        Peak absolute rate {run.exposure.dgdt_max_g_per_s.toFixed(2)} G/s · Negative {run.exposure.negative_s.toFixed(3)} s</p>
      <p>Full-resolution minima · HLAP {run.min_hlap_1ms_mmHg.toFixed(3)} mmHg · Reserve {run.min_reserve_1ms_s.toFixed(3)} s</p>
      <p>At {sample.time_ms} ms · Integrated Gz {sample.gz.toFixed(5)} G · CPP {sample.cpp_mmHg.toFixed(2)} mmHg · Oxygen ratio {sample.oxygen_ratio.toFixed(4)}</p>
      <table><thead><tr><th>Channel</th><th>Flow (dL/min)</th><th>Reserve (s)</th><th>Life (s)</th></tr></thead>
        <tbody>{endpoints.map(key => <tr key={key}><th scope="row">{labels[key]}</th>
          <td>{sample[key].flow_dl_min.toFixed(3)}</td><td>{sample[key].reserve_s.toFixed(3)}</td><td>{sample[key].life_s.toFixed(3)}</td>
        </tr>)}</tbody></table>
      <p>{advanced ? 'Flow channels in dL/min are FAA oxygen-weighted reserve inputs. The relative cerebral flow index is dimensionless.'
        : input.research?.heart_map_mmhg ? 'Heart MAP is supplied by telemetry.' : 'Pressure is the modeled heart-level proxy.'} Gz follows the requested waveform. Other channels show {run.sampleInterval_ms} ms samples, endpoints and transitions.</p>
      {advanced && <p>Revision {advanced.source_revision} · {advanced.solver.dt_ms} ms integration ·
        deficit {advanced.summary.deficit_mmHg_s.toFixed(2)} mmHg·s. The model uses reduced CVSim dynamics and FAA event banks.
        The early +3 Gz response recovers too soon in the Stevenson comparison. No validated prediction intervals.
        {' '}<a href="https://doi.org/10.1152/japplphysiol.00314.2019">Circulation model source</a></p>}
      <a href="https://www.faa.gov/sites/faa.gov/files/OAM202305.pdf" target="_blank" rel="noreferrer">FAA CGEM User’s Guide</a>
    </details>
    {run.warnings.map(w => <p className="cg-caption" key={w}>{w}</p>)}
  </section>;
}
