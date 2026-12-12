/**
 * G-Force Distribution Histogram
 * 
 * Statistical distribution of G-force values throughout the maneuver.
 * Helps identify predominant G-loading patterns.
 */

import React, { useMemo } from 'react';
import { BaseChart, type ChartOption } from './BaseChart';
import { calculateHistogram } from '../../utils/calculations';

interface GDistributionChartProps {
  gValues: number[];
  title?: string;
  height?: number;
  bins?: number;
}

export const GDistributionChart: React.FC<GDistributionChartProps> = ({
  gValues,
  title = 'G-Force Distribution',
  height = 350,
  bins = 20,
}) => {
  const option = useMemo<ChartOption>(() => {
    if (!gValues || gValues.length === 0) {
      return {
        title: { text: title, left: 'center' },
        graphic: {
          type: 'text',
          left: 'center',
          top: 'middle',
          style: { text: 'No data available', fill: '#64748b' },
        },
      };
    }

    const { labels, counts } = calculateHistogram(gValues, bins);

    return {
      backgroundColor: 'transparent',
      title: {
        text: title,
        subtext: 'Periodic and event rows · irregular sampling',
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
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(15, 23, 42, 0.95)',
        borderColor: 'rgba(71, 85, 105, 0.5)',
        textStyle: { color: '#f1f5f9' },
        formatter: (params: { name: string; value: number }[]) => {
          const p = params[0];
          return `<div style="font-weight:600;">G Range: ${p.name}</div>
                  <div>Samples: ${p.value}</div>`;
        },
      },
      grid: {
        left: 50,
        right: 30,
        top: 60,
        bottom: 80,
      },
      xAxis: {
        type: 'category',
        data: labels,
        name: 'G-Force Range',
        nameLocation: 'middle',
        nameGap: 50,
        nameTextStyle: { color: '#94a3b8', fontSize: 12 },
        axisLabel: {
          color: '#94a3b8',
          fontSize: 9,
          rotate: 45,
          interval: Math.floor(labels.length / 10),
        },
        axisLine: { lineStyle: { color: '#475569' } },
      },
      yAxis: {
        type: 'value',
        name: 'Count',
        nameLocation: 'middle',
        nameGap: 35,
        nameTextStyle: { color: '#94a3b8', fontSize: 12 },
        axisLabel: { color: '#94a3b8', fontSize: 11 },
        axisLine: { lineStyle: { color: '#475569' } },
        splitLine: {
          lineStyle: { color: 'rgba(71, 85, 105, 0.2)', type: 'dashed' },
        },
      },
      series: [{
        type: 'bar',
        data: counts.map((count) => ({
          value: count,
          itemStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: '#5fd9c0' },
                { offset: 1, color: '#467c99' },
              ],
            },
            borderRadius: [4, 4, 0, 0],
          },
        })),
        barWidth: '70%',
        emphasis: {
          itemStyle: {
            shadowBlur: 10,
            shadowColor: 'rgba(0, 0, 0, 0.3)',
          },
        },
      }],
      animation: true,
      animationDuration: 600,
    };
  }, [gValues, title, bins]);

  return <BaseChart option={option} height={height} />;
};

export default GDistributionChart;
