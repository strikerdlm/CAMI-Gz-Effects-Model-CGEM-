import React, { useMemo } from 'react';
import { BaseChart, type ChartOption } from './BaseChart';
import type { StateSummary } from '../../utils/cgemStates';

interface StateDurationsChartProps {
  summary: StateSummary;
  title?: string;
  height?: number;
}

export const StateDurationsChart: React.FC<StateDurationsChartProps> = ({
  summary,
  title = 'Modeled loss duration',
  height = 350,
}) => {
  const option = useMemo<ChartOption>(() => {
    const { channels, observed, anyLossSeconds } = summary;
    const labels = [...channels.map(channel => channel.name), 'Any loss'];
    const values = [...channels.map(channel => channel.lossSeconds), anyLossSeconds];
    return {
      backgroundColor: 'transparent',
      title: {
        text: title,
        subtext: `${observed.toFixed(3)} s from first sample to end`,
        left: 'center',
        top: 10,
        textStyle: { color: '#f1f5f9', fontSize: 16 },
        subtextStyle: { color: '#94a3b8', fontSize: 12 },
      },
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: 'rgba(15, 23, 42, 0.95)',
        textStyle: { color: '#f1f5f9' },
        formatter: ({ dataIndex, value }: { dataIndex: number; value: number }) => {
          const fraction = observed > 0 ? ` · ${(100 * value / observed).toFixed(1)}%` : '';
          return `${labels[dataIndex]}<br/>${value.toFixed(3)} s${fraction}`;
        },
      },
      grid: { left: 76, right: 80, top: 72, bottom: 50 },
      xAxis: {
        type: 'value',
        max: observed || 1,
        name: 'Duration (s)',
        nameLocation: 'middle',
        nameGap: 28,
        nameTextStyle: { color: '#94a3b8' },
        axisLabel: { color: '#94a3b8', fontSize: 11, hideOverlap: true },
        splitLine: { lineStyle: { color: '#273747', type: 'dashed' } },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: labels,
        axisLabel: { color: '#e2e8f0' },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      series: [{
        type: 'bar',
        showBackground: true,
        backgroundStyle: { color: '#233243' },
        data: values.map((value, i) => ({
          value,
          itemStyle: { color: channels[i]?.color ?? '#5fd9c0', borderRadius: [0, 3, 3, 0] },
        })),
        barWidth: '55%',
        label: {
          show: true,
          position: 'right',
          color: '#c4d2e0',
          fontSize: 11,
          formatter: ({ value }: { value: number }) => `${value.toFixed(3)} s`,
        },
      }],
      animationDuration: 350,
    };
  }, [summary, title]);

  return (
    <>
      <BaseChart option={option} height={height} />
      <p className="text-xs text-surface-400">
        CGEM flags hold until the next sample or run end. Channels can overlap.
        Any loss counts overlapping time once.
      </p>
    </>
  );
};

export default StateDurationsChart;
