import { useMemo, useRef, useState } from "react";
import { Activity, ArrowUpRight, Pause, Play } from "lucide-react";
import { Link } from "react-router-dom";
import { ProfileSelector } from "../components/ui";
import { GForceLineChart } from "../components/charts";
import { MANEUVERS, MANEUVERS_BY_ID } from "../data/maneuvers";
import { calculateProfileStats, buildTimeSeries } from "../utils/calculations";
import "./overview.css";

function FlightPreview() {
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  return (
    <section
      className="overview-preview"
      aria-label="Extra 300L flight simulation"
    >
      <video
        ref={player}
        muted
        playsInline
        preload="none"
        poster={import.meta.env.BASE_URL + "steep-turn.webp"}
        src={import.meta.env.BASE_URL + "steep-turn.webm"}
        aria-label="Simulated Extra 300L rolling into a steep turn"
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => setUnavailable(true)}
      />
      <div className="overview-intro">
        <span className="overview-label">CAMI G-Effects Model</span>
        <h1>G-effects in flight</h1>
        <p>
          Follow the Extra 300L through seven maneuvers. See how the load changes
          and when the model predicts vision loss or G-LOC.
        </p>
        <Link to="/simulator" className="overview-launch">
          Open flight lab <ArrowUpRight size={18} />
        </Link>
      </div>
      {!unavailable && (
        <button
          className="overview-preview-control"
          onClick={() => {
            const video = player.current;
            if (!video) return;
            if (video.paused)
              void video.play().catch(() => setUnavailable(true));
            else video.pause();
          }}
        >
          {playing ? (
            <Pause size={14} />
          ) : (
            <Play size={14} fill="currentColor" />
          )}
          {playing ? "Pause preview" : "Preview steep turn"}
        </button>
      )}
    </section>
  );
}

export function OverviewPage() {
  const [id, setId] = useState("high_g_turn");
  const profile = MANEUVERS_BY_ID[id];
  const stats = useMemo(
    () => calculateProfileStats(profile.samples),
    [profile],
  );
  const series = useMemo(() => buildTimeSeries(profile.samples), [profile]);
  const min = Math.min(...profile.samples.map((s) => s.nz));
  const max = Math.max(...profile.samples.map((s) => s.nz));
  const signed = (n: number) => (n > 0 ? "+" : "") + n.toFixed(2);
  return (
    <div className="overview">
      <FlightPreview />
      <section aria-label="Maneuver profiles">
        <div className="overview-catalog">
          <div>
            <span className="overview-label">
              {MANEUVERS.length} G profiles
            </span>
            <h2>Maneuver library</h2>
          </div>
          <ProfileSelector
            selectedProfileId={id}
            onSelect={setId}
            className="overview-selector"
          />
          <div className="overview-links">
            <Link to={`/simulator?id=${id}`}>
              <Play size={15} /> Replay trace
            </Link>
            <Link to={`/replay?id=${id}`}>
              <Activity size={16} /> Compare models
            </Link>
            <Link to={`/dashboard?id=${id}`}>
              <Activity size={16} /> View response
            </Link>
          </div>
        </div>
        <dl className="overview-stats">
          {[
            ["Duration", stats.total_duration_s.toFixed(2), "s"],
            ["Maximum Gz", signed(max), "G"],
            ["Minimum Gz", signed(min), "G"],
            ["Mean Gz", signed(stats.weighted_mean_g), "G"],
            ["Positive G dose", stats.positive_g_dose.toFixed(2), "G·s"],
            ["RMS load", stats.rms_g.toFixed(2), "G"],
          ].map(([label, value, unit]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {value}
                <small>{unit}</small>
              </dd>
            </div>
          ))}
        </dl>
        <div className="overview-analysis">
          <div className="overview-chart">
            <GForceLineChart
              title="Signed normal load"
              times={series.times}
              gValues={series.gValues}
              duration={stats.total_duration_s}
              height={330}
              showThresholds={false}
              showZones={false}
            />
          </div>
          <aside>
            <span className="overview-label">Exposure summary</span>
            <h3>{profile.id.replaceAll("_", " ")}</h3>
            <p>{profile.description}</p>
            <dl>
              <div>
                <dt>Above +3 G</dt>
                <dd>{stats.time_above_3g_s.toFixed(2)} s</dd>
              </div>
              <div>
                <dt>Below −1 G</dt>
                <dd>{stats.time_below_neg1g_s.toFixed(2)} s</dd>
              </div>
              <div>
                <dt>95th percentile of |Gz|</dt>
                <dd>{stats.p95_abs_g.toFixed(2)} G</dd>
              </div>
            </dl>
            <p>Source · {profile.source || profile.filename}</p>
          </aside>
        </div>
        <p className="overview-foot">
          Catalog profiles include measured and synthesized loads. Durations
          describe the selected profile. Open the dashboard to inspect
          subject-specific model events.{" "}
          <a href="https://www.faa.gov/sites/faa.gov/files/OAM202305.pdf">
            CGEM User’s Guide
          </a>
        </p>
      </section>
    </div>
  );
}
export default OverviewPage;
