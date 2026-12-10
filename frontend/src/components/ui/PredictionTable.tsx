/**
 * Prediction table — renders the per-target output from POST /predict.
 *
 * Per the Phase-3 model card, censored time targets show
 *   E[t | event=1]    (point + conformal PI on the same scale)
 *   plus a separate event probability badge
 * Continuous targets show
 *   point ± conformal interval
 */

import React from 'react';
import { motion } from 'framer-motion';
import type { TargetPrediction } from '../../services/types';

interface PredictionTableProps {
  targets: TargetPrediction[];
}

const TARGET_LABELS: Record<string, string> = {
  time_to_greyout_s: 'Time to greyout',
  time_to_blackout_s: 'Time to blackout',
  time_to_gloc_s: 'Time to G-LOC',
  hlap_min: 'Min. heart-level MAP',
  c_bank_min: 'Consciousness bank min',
};

const formatRange = (lo: number | null, hi: number | null): string => {
  if (lo === null || hi === null) return '—';
  return `[${lo.toFixed(2)}, ${hi.toFixed(2)}]`;
};

function calibrationLabel(target: TargetPrediction): string {
  const c = target.interval_calibration;
  if (!c) return 'Calibration scope not reported';
  if (c.scope === 'unavailable') return 'Interval unavailable';
  const label = c.scope === 'category' ? 'Category calibration' : 'Pooled calibration';
  return c.n_calibration === null ? label : `${label} · n=${c.n_calibration}`;
}

export const PredictionTable: React.FC<PredictionTableProps> = ({ targets }) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="overflow-hidden rounded-2xl border border-surface-700/50"
    >
      <table className="w-full text-sm">
        <thead className="bg-surface-800/60 text-surface-400 uppercase text-xs tracking-wider">
          <tr>
            <th className="px-4 py-3 text-left font-medium">Target</th>
            <th className="px-4 py-3 text-right font-medium">Event probability</th>
            <th className="px-4 py-3 text-right font-medium">Point estimate</th>
            <th className="px-4 py-3 text-right font-medium">Prediction interval</th>
            <th className="px-4 py-3 text-right font-medium">P × conditional time</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-700/50">
          {targets.map((t) => {
            const isCensored = t.censored;
            const label = TARGET_LABELS[t.target] ?? t.target;
            return (
              <tr key={t.target} className="hover:bg-surface-800/30 transition-colors">
                <td className="px-4 py-3 text-surface-200 font-medium">
                  <div>{label}</div>
                  <div className="mt-0.5 text-[11px] font-normal text-surface-500">
                    {isCensored
                      ? 'Conditional time if event occurs'
                      : 'Direct surrogate output'}
                  </div>
                </td>
                <td className="px-4 py-3 text-right text-surface-300 tabular-nums">
                  {isCensored && t.event_probability !== null && t.event_probability !== undefined
                    ? `${(t.event_probability * 100).toFixed(1)} %`
                    : '—'}
                </td>
                <td className="px-4 py-3 text-right text-white tabular-nums">
                  {t.point.toFixed(3)}
                </td>
                <td className="px-4 py-3 text-right text-surface-400 tabular-nums">
                  {formatRange(t.lo, t.hi)}
                  <div className="mt-0.5 text-[11px] text-surface-400">
                    <span>{calibrationLabel(t)}</span>
                    {t.lo !== null && t.hi !== null && t.interval_calibration?.nominal_coverage != null
                      ? ` · ${(100 * t.interval_calibration.nominal_coverage).toFixed(0)} % nominal`
                      : ''}
                  </div>
                </td>
                <td className="px-4 py-3 text-right text-surface-300 tabular-nums">
                  {isCensored && t.expected_time_s !== null && t.expected_time_s !== undefined
                    ? t.expected_time_s.toFixed(3)
                    : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="bg-surface-800/40 text-xs text-surface-500 px-4 py-2 leading-relaxed">
        For censored time targets, conditional time means E[t | event=1], and
        the interval describes event-positive simulations only. P × conditional time
        is a separate convenience value. Pooled calibration is not a category-specific
        coverage claim. Nominal coverage is a calibration target, not measured
        performance in people or flight operations.
      </p>
    </motion.div>
  );
};

export default PredictionTable;
