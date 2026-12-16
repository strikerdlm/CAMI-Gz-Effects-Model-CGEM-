import { useEffect, useMemo, useRef, useState } from 'react';
import { Quaternion, Vector3, WebGLRenderer } from 'three';
import { createCockpit } from '../../features/flight/cockpit/cockpit';
import type { Airframe } from '../../features/flight/cockpit/motion';
import anchors from '../../features/flight/cockpit/guided.json';
import loads from '../../calculators/cgemGuided.json';
import { lessons } from './replay';

type Lesson = keyof typeof lessons;
type Frame = Airframe & { feet: number };

function frames(id: Lesson): Frame[] {
  return anchors[id].map(([ms,x,y,z,w,n,e,d,heading,roll,pitch,vs,ias,aileron,elevator,rpm,feet]) => ({
    t_s: ms / 1000, quaternion: [x,y,z,w], velocity_mps: [n,e,d], feet,
    heading_deg: heading, roll_deg: roll, pitch_deg: pitch, vertical_speed_fpm: vs, ias_kts: ias,
    gz: loads[id][ms / 10], controls: { aileron_deg: aileron, elevator_deg: elevator, rpm },
  }));
}

/** Flight dynamics remain in the pinned solver. Seek the same 10 Hz anchors
 * in either direction, without accumulating animation-clock drift. */
export default function GuidedCockpit({ lesson, ms, pressure }: { lesson: Lesson; ms: number; pressure: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const flight = useMemo(() => frames(lesson), [lesson]);
  const [unavailable, setUnavailable] = useState(false);
  const [detail, setDetail] = useState(true);
  const render = useRef<(frame: Frame, detail: boolean) => void>(undefined);
  const frame = flight[Math.min(flight.length - 1, Math.floor(ms / 100) + Number(ms === flight.at(-1)!.t_s * 1000 && ms % 100 > 0))];
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    let renderer: WebGLRenderer | undefined;
    let panel: ReturnType<typeof createCockpit> | undefined;
    try {
      renderer = new WebGLRenderer({ canvas: node, antialias: true, alpha: true });
      renderer.autoClear = false;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      panel = createCockpit(flight);
    } catch {
      renderer?.dispose();
      const fallback = requestAnimationFrame(() => setUnavailable(true));
      return () => cancelAnimationFrame(fallback);
    }
    const light = new Vector3(-1, 1, -2).normalize();
    const attitude = new Quaternion();
    const draw = (state: Frame, close: boolean) => {
      if (!renderer || !panel || !node.clientWidth || !node.clientHeight) return;
      renderer.setSize(node.clientWidth, node.clientHeight, false);
      renderer.clear();
      attitude.set(...state.quaternion).normalize();
      panel.render(renderer, state, state.feet, 1013.25, node.clientWidth, node.clientHeight, light, attitude, close ? 'six' : 'all');
    };
    render.current = draw;
    return () => { render.current = undefined; panel.dispose(); renderer.dispose(); };
  }, [flight]);
  useEffect(() => {
    const resize = () => render.current?.(frame, detail);
    const watcher = new ResizeObserver(resize);
    if (canvas.current) watcher.observe(canvas.current);
    resize();
    return () => watcher.disconnect();
  }, [frame, detail]);
  return <section className="cg-cockpit" aria-label="Synchronized Extra 300L instruments">
    <div className="cg-legend"><strong>{lessons[lesson]}</strong>
      <span>{frame.ias_kts.toFixed(0)} KIAS · {frame.feet.toFixed(0)} ft · {pressure.toFixed(1)} mmHg</span>
      {!unavailable && <button className="cg-outline" onClick={() => setDetail(v => !v)}>{detail ? 'Full panel' : 'Six-pack'}</button>}
    </div>
    <canvas hidden={unavailable} ref={canvas} aria-label="3D flight instruments" />
    <p className="cg-caption">{unavailable ? 'WebGL unavailable. ' : ''}Instrument frames at 10 Hz · simulated solo flight · 1013.25 hPa. Pressure follows the replay cursor.</p>
  </section>;
}
