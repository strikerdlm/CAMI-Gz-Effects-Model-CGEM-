import { useMemo } from "react";
import { adaptCgemRun } from "../../services/runCgemAdapter";
import { summarizeStates } from "../../utils/cgemStates";
import type { CGEMRunResponse } from "../../services/types";
import { flagLabel } from "./lessonData";
import type { PhysiologySample } from "./types";

export function ResponseTimeline({
  result,
  time,
  sample,
  seek,
}: {
  result: CGEMRunResponse;
  time: number;
  sample: PhysiologySample | null;
  seek: (time: number) => void;
}) {
  const summary = useMemo(
    () => summarizeStates(adaptCgemRun(result)),
    [result],
  );
  if (!summary || summary.duration <= 0)
    return <p className="flight-error">Event timing unavailable.</p>;
  const percent = (t: number) => `${(100 * t) / summary.duration}%`;
  const events = summary.channels
    .flatMap((channel) =>
      channel.spans
        .filter((s) => s.flag !== 0)
        .map((s) => ({ ...s, name: channel.name })),
    )
    .sort((a, b) => a.start - b.start);
  return (
    <div className="response-timeline">
      <div className="response-caption">
        <span>Model state</span>
        <span>Loss time</span>
      </div>
      {summary.channels.map(({ key, name, spans, lossSeconds }) => {
        const state =
          time === summary.duration
            ? spans.at(-1)?.flag
            : spans.find((s) => s.start <= time && time < s.end)?.flag;
        const status = state === undefined ? "—" : flagLabel(state);
        return (
          <div key={key} className="response-channel" data-state={state}>
            <span>{name}</span>
            <strong>{status}</strong>
            <div className="response-track" aria-hidden="true">
              {spans.map((s) => (
                <i
                  key={s.start}
                  data-state={s.flag}
                  style={{
                    left: percent(s.start),
                    width: percent(s.end - s.start),
                  }}
                />
              ))}
              <b style={{ left: percent(time) }} />
            </div>
            <span>{lossSeconds.toFixed(3)} s</span>
          </div>
        );
      })}
      <p className="flight-sample-note">
        {sample
          ? `CGEM at ${sample.time_s.toFixed(3)} s · held until the next sample.`
          : `First native sample at ${summary.first.toFixed(3)} s.`}{" "}
        Loss times cover the full run and can overlap.
      </p>
      {events.length > 0 && (
        <div
          className="flight-predicted-events"
          aria-label="Modeled state changes"
        >
          {events.map((event) => (
            <button
              key={event.name + event.start}
              onClick={() => seek(event.start)}
              data-state={event.flag}
              aria-pressed={time === event.start}
            >
              {event.name} · {event.flag === 1 ? "loss" : "recovered"} ·{" "}
              {event.start.toFixed(3)} s
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
