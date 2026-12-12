import type { CGEMResult } from '../types';

// The API normalizes the counters in FAA CGEM User's Guide, Appendix C.
// All three channels share the same coding, including "Conscious".
export type StateFlag = 0 | 1 | 2;
export interface StateSpan {
  start: number;
  end: number;
  flag: StateFlag;
}

/**
 * Consecutive samples in the same state form a single half-open span.
 * A transition at the exact endpoint has zero duration but remains seekable.
 * The API has already reconciled simultaneous event and periodic rows.
 */
export function stateSpans(times: number[], flags: number[], duration: number): StateSpan[] {
  if (!Number.isFinite(duration) || times.length !== flags.length) return [];
  const spans: StateSpan[] = [];
  for (let i = 0; i < times.length; i++) {
    const start = times[i];
    const flag = flags[i];
    if (!Number.isFinite(start) || start < 0 || start > duration ||
        (i > 0 && start <= times[i - 1]) || (flag !== 0 && flag !== 1 && flag !== 2)) {
      return [];
    }
    const previous = spans.at(-1);
    if (previous?.flag === flag) continue;
    if (previous) previous.end = start;
    spans.push({ start, end: duration, flag });
  }
  return spans;
}

export const CHANNELS = [
  { name: 'Greyout', key: 'flags_ne2', color: '#a5bacf' },
  { name: 'Blackout', key: 'flags_non2', color: '#fbbf24' },
  { name: 'G-LOC', key: 'flags_n2', color: '#fb7185' },
] as const;

export function summarizeStates(result: CGEMResult) {
  const times = result.times_s;
  const duration = result.duration_s ?? times.at(-1);
  if (!times.length || duration === undefined) return null;
  const channels = CHANNELS.map(channel => {
    const spans = stateSpans(times, result[channel.key], duration);
    const losses = spans.filter(span => span.flag === 1);
    const lossSeconds = losses.reduce((sum, span) => sum + (span.end - span.start), 0);
    return { ...channel, spans, losses, lossSeconds };
  });
  if (channels.some(channel => !channel.spans.length)) return null;

  // The three banks can be depleted simultaneously. Count any loss once.
  let anyLossSeconds = 0;
  for (let i = 0; i < times.length; i++) {
    if (channels.some(({ key }) => result[key][i] === 1)) {
      anyLossSeconds += (times[i + 1] ?? duration) - times[i];
    }
  }
  return { channels, duration, first: times[0], observed: duration - times[0], anyLossSeconds };
}

export type StateSummary = NonNullable<ReturnType<typeof summarizeStates>>;
