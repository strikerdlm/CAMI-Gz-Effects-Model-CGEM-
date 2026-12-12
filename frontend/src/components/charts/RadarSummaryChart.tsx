/**
 * Radar Summary Chart
 * 
 * Multi-dimensional radar visualization of key physiological metrics.
 * Axes combine catalog exposure statistics and the union of CGEM losses.
 */

import React, { useMemo } from 'react';
import { BaseChart, type ChartOption } from './BaseChart';
import type { ProfileStats } from '../../types';
import type { StateSummary } from '../../utils/cgemStates';

interface RadarSummaryChartProps {
  summary: StateSummary;
  stats: ProfileStats;
  title?: string;
  height?: number;
}

export const RadarSummaryChart: React.FC<RadarSummaryChartProps> = ({
  summary,
  stats,
  title = 'Exposure summary',
  height = 400,
}) => {
  const option = useMemo<ChartOption>(() => {
    const positive = stats.max_positive_g;
    const negative = Math.abs(stats.max_negative_g);
    const { anyLossSeconds, observed } = summary;
    // Five equal, readable rings even for subsecond endpoints.
    const scale = (value: number) => Math.ceil(value / 5) * 5;
    const indicators = [
      { name: 'Peak +G', max: Math.max(10, scale(positive)) },
      { name: 'Peak |−G|', max: Math.max(5, scale(negative)) },
      { name: 'Any loss (s)', max: Math.max(5, scale(observed)) },
      { name: '+G dose (G·s)', max: Math.max(50, scale(stats.positive_g_dose)) },
      { name: 'RMS G', max: Math.max(5, scale(stats.rms_g)) },
    ];
    const values = [positive, negative, anyLossSeconds, stats.positive_g_dose, stats.rms_g];

    return {
      backgroundColor: 'transparent',
      title: {
        text: title,
        subtext: 'Catalog loads · CGEM loss time · variable scales',
        subtextStyle: { color: '#94a3b8', fontSize: 11 },
        left: 'center',
        top: 10,
        textStyle: {
          color: '#f1f5f9',
          fontSize: 16,
          fontWeight: 600,
        },
      },
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(15, 23, 42, 0.95)',
        borderColor: 'rgba(71, 85, 105, 0.5)',
        textStyle: { color: '#f1f5f9' },
      },
      legend: {
        data: ['Current Profile'],
        bottom: 10,
        textStyle: { color: '#94a3b8' },
      },
      radar: {
        center: ['50%', '55%'],
        radius: '54%',
        startAngle: 90,
        splitNumber: 5,
        shape: 'polygon',
        indicator: indicators,
        axisName: {
          color: '#e2e8f0',
          fontSize: 11,
          fontWeight: 500,
        },
        splitArea: {
          areaStyle: {
            color: ['rgba(56, 189, 248, 0.03)', 'rgba(56, 189, 248, 0.08)'],
          },
        },
        splitLine: {
          lineStyle: {
            color: 'rgba(71, 85, 105, 0.3)',
          },
        },
        axisLine: {
          lineStyle: {
            color: 'rgba(71, 85, 105, 0.4)',
          },
        },
      },
      series: [{
        name: 'Exposure',
        type: 'radar',
        data: [{
          value: values,
          name: 'Current Profile',
          symbol: 'circle',
          symbolSize: 6,
          itemStyle: {
            color: '#3b82f6',
          },
          lineStyle: {
            width: 2,
            color: '#3b82f6',
          },
          areaStyle: {
            color: {
              type: 'radial',
              x: 0.5,
              y: 0.5,
              r: 0.5,
              colorStops: [
                { offset: 0, color: 'rgba(59, 130, 246, 0.4)' },
                { offset: 1, color: 'rgba(59, 130, 246, 0.1)' },
              ],
            },
          },
        }],
      }],
      animation: true,
      animationDuration: 800,
    };
  }, [summary, stats, title]);

  return <BaseChart option={option} height={height} />;
};

export default RadarSummaryChart;
