/**
 * Variable Insights Panel
 *
 * Interactive explanation panel for key CGEM variables.
 * Selecting a variable highlights it in the model dynamics chart.
 */

import React, { useMemo } from 'react';
import { Activity, Brain, Eye, Gauge, Shield } from 'lucide-react';
import { cn } from '../../utils';
import type { CGEMResult } from '../../types';
import type { ModelVariableKey } from '../charts/ModelDynamicsChart';

interface VariableInsightsPanelProps {
  result: CGEMResult;
  selectedVariable: ModelVariableKey;
  onSelect: (variable: ModelVariableKey) => void;
  className?: string;
}

interface VariableInsight {
  key: ModelVariableKey;
  label: string;
  unit: string;
  formula: string;
  explanation: string;
  primaryValue: string;
  secondaryMetric: string;
  statistic: 'Minimum' | 'Maximum';
  accentClass: string;
  icon: React.ElementType;
}

export const VariableInsightsPanel: React.FC<VariableInsightsPanelProps> = ({
  result,
  selectedVariable,
  onSelect,
  className,
}) => {
  const insights = useMemo<VariableInsight[]>(() => {
    // Sample extrema describe the reported series. The native flags, not a
    // generic G or flow cutoff, identify modeled visual or conscious loss.
    const maxGeff = Math.max(...result.geff_values);
    const minFlow = Math.min(...result.f_con_values);
    const minCBank = Math.min(...result.c_bank_values);
    const minBOBank = Math.min(...result.bo_bank_values);
    const maxHlap = Math.max(...result.hlap_values);
    const minHlap = Math.min(...result.hlap_values);

    return [
      {
        key: 'geff',
        label: 'G_eff',
        unit: 'G',
        formula: 'G_eff = |Gz| in the CGEM flow calculation',
        explanation:
          'CGEM uses load magnitude to calculate flow. Check the signed G trace to distinguish a push from a pull.',
        primaryValue: `${maxGeff.toFixed(2)} G`,
        secondaryMetric: `Signed range ${Math.min(...result.g_values).toFixed(2)} to ${Math.max(...result.g_values).toFixed(2)} G`,
        statistic: 'Maximum',
        accentClass: 'text-sky-300 border-sky-400/40 bg-sky-500/10',
        icon: Activity,
      },
      {
        key: 'f_con',
        label: 'F_con',
        unit: 'dl/min',
        formula: 'F_con · oxygen-adjusted cerebral flow',
        explanation:
          'This flow supplies the modeled consciousness reserve. The timing of loss also depends on prior depletion and replenishment.',
        primaryValue: `${minFlow.toFixed(2)} dl/min`,
        secondaryMetric: `Maximum ${Math.max(...result.f_con_values).toFixed(2)} dl/min`,
        statistic: 'Minimum',
        accentClass: 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10',
        icon: Brain,
      },
      {
        key: 'c_bank',
        label: 'C_bank',
        unit: 's',
        formula: 'C_bank · consciousness reserve',
        explanation:
          'CGEM reports loss when this reserve is exhausted and recovery when the reserve refills. Use the flags to time those transitions.',
        primaryValue: `${minCBank.toFixed(2)} s`,
        secondaryMetric: `Maximum ${Math.max(...result.c_bank_values).toFixed(2)} s`,
        statistic: 'Minimum',
        accentClass: 'text-amber-300 border-amber-400/40 bg-amber-500/10',
        icon: Shield,
      },
      {
        key: 'bo_bank',
        label: 'BO_bank',
        unit: 's',
        formula: 'BO_bank · central vision reserve',
        explanation:
          'CGEM tracks central and peripheral vision separately. This output follows the central reserve associated with blackout.',
        primaryValue: `${minBOBank.toFixed(2)} s`,
        secondaryMetric: `Maximum ${Math.max(...result.bo_bank_values).toFixed(2)} s`,
        statistic: 'Minimum',
        accentClass: 'text-rose-300 border-rose-400/40 bg-rose-500/10',
        icon: Eye,
      },
      {
        key: 'hlap',
        label: 'HLAP',
        unit: 'mmHg',
        formula: 'HLAP · heart-level mean arterial pressure',
        explanation:
          'The pressure at heart level contributes to modeled flow through the brain and eyes. Those regions have distinct pressure gradients.',
        primaryValue: `${maxHlap.toFixed(1)} mmHg`,
        secondaryMetric: `Minimum ${minHlap.toFixed(1)} mmHg · range ${(maxHlap - minHlap).toFixed(1)} mmHg`,
        statistic: 'Maximum',
        accentClass: 'text-violet-300 border-violet-400/40 bg-violet-500/10',
        icon: Gauge,
      },
    ];
  }, [result]);

  const selectedInsight = insights.find((insight) => insight.key === selectedVariable) ?? insights[0];
  if (!selectedInsight) {
    return null;
  }

  return (
    <div className={cn('premium-panel rounded-2xl p-4 space-y-3', className)}>
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-white">Variable Explanations</h3>
        <span className="text-xs text-surface-400">Native samples</span>
      </div>

      <div className="space-y-2">
        {insights.map((insight) => {
          const Icon = insight.icon;
          const isSelected = insight.key === selectedVariable;
          return (
            <button
              key={insight.key}
              onClick={() => onSelect(insight.key)}
              className={cn(
                'w-full text-left rounded-xl p-3 border transition-all duration-200',
                insight.accentClass,
                isSelected ? 'ring-1 ring-white/25 shadow-lg shadow-black/25' : 'opacity-80 hover:opacity-100'
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <Icon className="w-4 h-4 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold">{insight.label}</p>
                    <p className="text-xs text-surface-200/90 mt-0.5">{insight.primaryValue}</p>
                  </div>
                </div>
                <span className="text-[11px] text-surface-400">
                  {insight.statistic}
                </span>
              </div>
              <p className="text-[11px] text-surface-300 mt-2">{insight.secondaryMetric}</p>
            </button>
          );
        })}
      </div>

      <div className="rounded-xl border border-surface-700/60 bg-surface-900/55 p-3">
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-sm font-semibold text-white">{selectedInsight.label}</h4>
          <span className="text-xs text-surface-400">{selectedInsight.unit}</span>
        </div>
        <p className="text-xs text-surface-300 mt-2 leading-relaxed">{selectedInsight.explanation}</p>
        <p className="text-[11px] text-primary-300 mt-2 font-mono">{selectedInsight.formula}</p>
      </div>
    </div>
  );
};

export default VariableInsightsPanel;
