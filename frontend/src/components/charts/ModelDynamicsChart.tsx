/**
 * Model Dynamics Chart
 *
 * Multi-axis visualization of key CGEM variables with synchronized event windows.
 * Designed to support scientific interpretation of model internals over time.
 */

import React, { useMemo } from 'react';
import { BaseChart, type ChartOption } from './BaseChart';
import type { CGEMResult } from '../../types';
import type { StateSummary } from '../../utils/cgemStates';

export type ModelVariableKey = 'geff' | 'f_con' | 'c_bank' | 'bo_bank' | 'hlap';

interface ModelDynamicsChartProps {
  result: CGEMResult;
  summary: StateSummary;
  title?: string;
  height?: number;
  focusVariable?: ModelVariableKey;
}

export const ModelDynamicsChart: React.FC<ModelDynamicsChartProps> = ({
  result,
  summary,
  title = 'CGEM Model Dynamics',
  height = 420,
  focusVariable,
}) => {
  const option = useMemo<ChartOption>(() => {
    const { times_s, geff_values, f_con_values, c_bank_values, bo_bank_values, hlap_values } = result;

    if (
      times_s.length === 0 ||
      geff_values.length !== times_s.length ||
      f_con_values.length !== times_s.length ||
      c_bank_values.length !== times_s.length ||
      bo_bank_values.length !== times_s.length ||
      hlap_values.length !== times_s.length
    ) {
      return {
        title: { text: title, left: 'center' },
        graphic: {
          type: 'text',
          left: 'center',
          top: 'middle',
          style: {
            text: 'No model dynamics available',
            fill: '#64748b',
            fontSize: 14,
          },
        },
      };
    }

    const geffMin = Math.floor(Math.min(...geff_values, -1));
    const geffMax = Math.ceil(Math.max(...geff_values, 1));
    const flowMax = Math.ceil(Math.max(...f_con_values, 55));
    const reserveMax = Math.ceil(Math.max(...c_bank_values, ...bo_bank_values, 8));
    const hlapMax = Math.ceil(Math.max(...hlap_values, 130));
    const hlapMin = Math.floor(Math.min(...hlap_values, 60));

    const isFocus = (key: ModelVariableKey): boolean => !focusVariable || focusVariable === key;
    const seriesOpacity = (key: ModelVariableKey): number => (isFocus(key) ? 1 : 0.28);
    const seriesWidth = (key: ModelVariableKey, focusedWidth: number, baseWidth: number): number =>
      isFocus(key) ? focusedWidth : baseWidth;

    // Loss windows come directly from native state transitions, including
    // simultaneous and recurrent events. Continuous values are plotted at
    // their own reported timestamps without smoothing or decimation.
    const markAreaData = summary.channels.flatMap(({ name, color, losses }) =>
      losses.map(({ start, end }) => [
        { name, xAxis: start, itemStyle: { color, opacity: 0.16 } },
        { xAxis: end },
      ])
    );

    return {
      backgroundColor: 'transparent',
      color: ['#38bdf8', '#4ade80', '#f59e0b', '#fb7185', '#a855f7'],
      title: {
        text: title,
        left: 'center',
        top: 8,
        textStyle: { color: '#f8fafc', fontSize: 16, fontWeight: 600 },
      },
      legend: {
        top: 40,
        formatter: (name: string) => {
          const units: Record<string, string> = {
            G_eff: 'G', F_con: 'dl/min', C_bank: 's', BO_bank: 's', HLAP: 'mmHg',
          };
          return `${name} (${units[name]})`;
        },
        textStyle: { color: '#94a3b8', fontSize: 11 },
        data: ['G_eff', 'F_con', 'C_bank', 'BO_bank', 'HLAP'],
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(2, 6, 23, 0.96)',
        borderColor: 'rgba(51, 65, 85, 0.75)',
        borderWidth: 1,
        textStyle: { color: '#f8fafc' },
        formatter: (params: unknown) => {
          type TooltipItem = {
            marker: string;
            seriesName: string;
            data: [number, number];
          };

          const items = Array.isArray(params) ? (params as TooltipItem[]) : [params as TooltipItem];
          const axisTime = items[0]?.data?.[0] ?? 0;
          let html = `<div style="font-weight:600;margin-bottom:6px;">Time ${axisTime.toFixed(3)} s</div>`;
          for (const item of items) {
            const value = item.data?.[1] ?? 0;
            const unit =
              item.seriesName === 'G_eff'
                ? 'G'
                : item.seriesName === 'F_con'
                  ? 'dl/min'
                  : item.seriesName === 'HLAP'
                    ? 'mmHg'
                    : 's';
            html += `<div style="display:flex;align-items:center;gap:6px;">${item.marker}<span>${item.seriesName}: ${value.toFixed(2)} ${unit}</span></div>`;
          }
          return html;
        },
      },
      grid: {
        left: 72,
        right: 72,
        top: 112,
        bottom: 82,
      },
      xAxis: {
        type: 'value',
        name: 'Time (s)',
        min: 0,
        max: summary.duration || 1,
        nameLocation: 'middle',
        nameGap: 28,
        nameTextStyle: { color: '#94a3b8' },
        axisLine: { lineStyle: { color: '#475569' } },
        axisLabel: { color: '#94a3b8', fontSize: 11, hideOverlap: true },
        splitLine: { lineStyle: { color: 'rgba(71, 85, 105, 0.2)', type: 'dashed' } },
      },
      yAxis: [
        {
          type: 'value',
          min: geffMin,
          max: geffMax,
          position: 'left',
          axisLine: { lineStyle: { color: '#38bdf8' } },
          axisLabel: { color: '#7dd3fc', fontSize: 10 },
          splitLine: { lineStyle: { color: 'rgba(71, 85, 105, 0.16)', type: 'dashed' } },
        },
        {
          type: 'value',
          min: 0,
          max: flowMax,
          position: 'right',
          axisLine: { lineStyle: { color: '#4ade80' } },
          axisLabel: { color: '#86efac', fontSize: 10 },
          splitLine: { show: false },
        },
        {
          type: 'value',
          min: 0,
          max: reserveMax,
          position: 'right',
          offset: 34,
          axisLine: { lineStyle: { color: '#fbbf24' } },
          axisLabel: { color: '#fcd34d', fontSize: 10 },
          splitLine: { show: false },
        },
        {
          type: 'value',
          min: hlapMin,
          max: hlapMax,
          position: 'left',
          offset: 34,
          axisLine: { lineStyle: { color: '#c084fc' } },
          axisLabel: { color: '#d8b4fe', fontSize: 10 },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: 'G_eff',
          type: 'line',
          yAxisIndex: 0,
          data: times_s.map((time, idx) => [time, geff_values[idx]]),
          symbol: 'circle',
          symbolSize: 4,
          itemStyle: { opacity: seriesOpacity('geff') },
          lineStyle: {
            width: seriesWidth('geff', 3.2, 1.8),
            color: '#38bdf8',
            opacity: seriesOpacity('geff'),
          },
          markArea: {
            label: { show: false },
            silent: true,
            data: markAreaData,
          },
        },
        {
          name: 'F_con',
          type: 'line',
          yAxisIndex: 1,
          data: times_s.map((time, idx) => [time, f_con_values[idx]]),
          symbol: 'circle',
          symbolSize: 4,
          itemStyle: { opacity: seriesOpacity('f_con') },
          lineStyle: {
            width: seriesWidth('f_con', 2.8, 1.8),
            color: '#4ade80',
            opacity: seriesOpacity('f_con'),
          },
        },
        {
          name: 'C_bank',
          type: 'line',
          yAxisIndex: 2,
          data: times_s.map((time, idx) => [time, c_bank_values[idx]]),
          symbol: 'circle',
          symbolSize: 4,
          itemStyle: { opacity: seriesOpacity('c_bank') },
          lineStyle: {
            width: seriesWidth('c_bank', 2.8, 1.6),
            color: '#f59e0b',
            opacity: seriesOpacity('c_bank'),
          },
        },
        {
          name: 'BO_bank',
          type: 'line',
          yAxisIndex: 2,
          data: times_s.map((time, idx) => [time, bo_bank_values[idx]]),
          symbol: 'circle',
          symbolSize: 4,
          itemStyle: { opacity: seriesOpacity('bo_bank') },
          lineStyle: {
            width: seriesWidth('bo_bank', 2.8, 1.6),
            color: '#fb7185',
            type: 'dashed',
            opacity: seriesOpacity('bo_bank'),
          },
        },
        {
          name: 'HLAP',
          type: 'line',
          yAxisIndex: 3,
          data: times_s.map((time, idx) => [time, hlap_values[idx]]),
          symbol: 'circle',
          symbolSize: 4,
          itemStyle: { opacity: seriesOpacity('hlap') },
          lineStyle: {
            width: seriesWidth('hlap', 2.8, 1.4),
            color: '#a855f7',
            opacity: seriesOpacity('hlap'),
          },
        },
      ],
      dataZoom: [
        {
          type: 'inside',
          xAxisIndex: 0,
          filterMode: 'none',
        },
        {
          type: 'slider',
          xAxisIndex: 0,
          height: 20,
          bottom: 10,
          borderColor: 'rgba(71, 85, 105, 0.35)',
          backgroundColor: 'rgba(15, 23, 42, 0.54)',
          fillerColor: 'rgba(56, 189, 248, 0.2)',
          handleStyle: { color: '#38bdf8' },
          textStyle: { color: '#94a3b8', fontSize: 10 },
        },
      ],
      animation: true,
      animationDuration: 420,
      animationDurationUpdate: 160,
      animationEasing: 'cubicOut',
    };
  }, [focusVariable, result, summary, title]);

  return <BaseChart option={option} height={height} />;
};

export default ModelDynamicsChart;
