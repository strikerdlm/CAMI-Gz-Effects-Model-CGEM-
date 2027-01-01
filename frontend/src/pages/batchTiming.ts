import type { PredictionResponse } from '../services/types';

export const timings = [
  { name: 'time_to_greyout_s', label: 'Greyout' },
  { name: 'time_to_blackout_s', label: 'Blackout' },
  { name: 'time_to_gloc_s', label: 'G-LOC' },
] as const;

export type Timing = (typeof timings)[number]['name'];
type Evidence =
  | { state: 'reported'; bounds: string; raw: string; source: string }
  | { state: 'unavailable' | 'unreported' | 'inconsistent' | 'missing'; reason: string };

const inconsistent: Evidence = { state: 'inconsistent', reason: 'Inconsistent interval' };
const percent = new Intl.NumberFormat('en', { style: 'percent', maximumSignificantDigits: 12 });

// Count numerical reports, not calibration successes. Older responses can
// contain both bounds but no target provenance. Never infer it from the request.
export function intervalEvidence(prediction: PredictionResponse, name: Timing): Evidence {
  const matches = prediction.targets.filter((t) => t?.target === name);
  if (!matches.length) return { state: 'missing', reason: 'Target missing' };
  if (matches.length !== 1) return { state: 'inconsistent', reason: 'Duplicate target' };

  const { lo, hi, point, interval_calibration: calibration } = matches[0];
  const scope = calibration?.scope;
  if (lo == null && hi == null) {
    if (!calibration) return { state: 'unreported', reason: 'Interval not reported' };
    // The API may still return metadata about an attempted calibration.
    if (scope === 'unavailable') return { state: 'unavailable', reason: 'Interval unavailable' };
    return inconsistent;
  }
  if (
    lo == null || hi == null || !Number.isFinite(lo) || !Number.isFinite(hi) ||
    !Number.isFinite(point) || lo > hi ||
    (calibration && scope !== 'category' && scope !== 'global')
  ) return inconsistent;

  const nominal = calibration?.nominal_coverage;
  const n = calibration?.n_calibration;
  if (
    (nominal != null && (!Number.isFinite(nominal) || nominal <= 0 || nominal >= 1)) ||
    (n != null && (!Number.isSafeInteger(n) || n <= 0))
  ) return inconsistent;

  const source = scope === 'category' ? 'Category' : scope === 'global' ? 'Pooled' : 'Source not reported';
  return {
    state: 'reported',
    // Significant rather than fixed digits preserve very small negative limits.
    bounds: `[${Number(lo.toPrecision(4))}, ${Number(hi.toPrecision(4))}] s`,
    raw: `[${lo}, ${hi}] s`,
    source: [
      source,
      n == null ? null : `n=${n}`,
      nominal == null ? null : `${percent.format(nominal)} nominal`,
    ].filter(Boolean).join(' · '),
  };
}
