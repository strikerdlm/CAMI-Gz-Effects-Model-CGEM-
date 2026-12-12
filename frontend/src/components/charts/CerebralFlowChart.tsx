/**
 * Cerebral Blood Flow Chart
 * 
 * Oxygen-adjusted flow proxies for the cerebral and retinal banks.
 * Based on CGEM model outputs (F_con, F_vis, F_bo).
 * 
 * References:
 * - Copeland & Whinnery (2023). DOT/FAA/AM-23/6
 * - FAA CGEM User’s Guide (2023), Appendix C, DOT/FAA/AM-23/5
 */

import React, { useMemo } from 'react';
import { BaseChart, type ChartOption } from './BaseChart';
import type { CGEMResult } from '../../types';

interface CerebralFlowChartProps {
  result: CGEMResult;
  title?: string;
  height?: number;
}

export const CerebralFlowChart: React.FC<CerebralFlowChartProps> = ({
  result,
  title = 'Cerebral and retinal flow proxies',
  height = 400,
}) => {
  const option = useMemo<ChartOption>(() => {
    const { times_s, f_con_values, f_vis_values, f_bo_values } = result;

    if (!times_s || times_s.length === 0) {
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

    return {
      backgroundColor: 'transparent',
      color: ['#3b82f6', '#22c55e', '#f59e0b'],
      title: {
        text: title,
        subtext: 'Oxygen-adjusted CGEM model outputs',
        left: 'center',
        top: 10,
        textStyle: {
          color: '#f1f5f9',
          fontSize: 16,
          fontWeight: 600,
        },
        subtextStyle: {
          color: '#94a3b8',
          fontSize: 11,
        },
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(15, 23, 42, 0.95)',
        borderColor: 'rgba(71, 85, 105, 0.5)',
        textStyle: { color: '#f1f5f9' },
        formatter: (params: { data: [number, number]; seriesName: string; color: string }[]) => {
          const time = params[0]?.data[0]?.toFixed(3) || '0';
          let html = `<div style="font-weight:600;margin-bottom:4px;">Time: ${time}s</div>`;
          for (const item of params) {
            const value = item.data[1]?.toFixed(1) || '0';
            html += `<div style="display:flex;align-items:center;gap:6px;">
              <span style="width:10px;height:10px;border-radius:50%;background:${item.color};"></span>
              <span>${item.seriesName}: ${value} dl/min</span>
            </div>`;
          }
          return html;
        },
      },
      legend: {
        data: ['F_con (brain)', 'F_vis (peripheral)', 'F_bo (central)'],
        top: 56,
        textStyle: { color: '#94a3b8', fontSize: 11 },
      },
      grid: {
        left: 60,
        right: 40,
        top: 114,
        bottom: 80,
      },
      xAxis: {
        type: 'value',
        name: 'Time (s)',
        min: 0,
        max: result.duration_s,
        nameLocation: 'middle',
        nameGap: 24,
        nameTextStyle: { color: '#94a3b8', fontSize: 12 },
        axisLabel: { color: '#94a3b8', fontSize: 11, hideOverlap: true },
        axisLine: { lineStyle: { color: '#475569' } },
        splitLine: {
          lineStyle: { color: 'rgba(71, 85, 105, 0.2)', type: 'dashed' },
        },
      },
      yAxis: {
        type: 'value',
        name: 'Flow (dl/min)',
        nameLocation: 'middle',
        nameGap: 45,
        nameTextStyle: { color: '#94a3b8', fontSize: 12 },
        axisLabel: { color: '#94a3b8', fontSize: 11, hideOverlap: true },
        axisLine: { lineStyle: { color: '#475569' } },
        splitLine: {
          lineStyle: { color: 'rgba(71, 85, 105, 0.2)', type: 'dashed' },
        },
        min: 0,
      },
      series: [
        {
          name: 'F_con (brain)',
          type: 'line',
          data: times_s.map((t, i) => [t, f_con_values[i]]),
          symbol: 'circle',
          symbolSize: 4,
          lineStyle: { width: 2.5, color: '#3b82f6' },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(59, 130, 246, 0.25)' },
                { offset: 1, color: 'rgba(59, 130, 246, 0)' },
              ],
            },
          },
        },
        {
          name: 'F_vis (peripheral)',
          type: 'line',
          data: times_s.map((t, i) => [t, f_vis_values[i]]),
          symbol: 'circle',
          symbolSize: 4,
          lineStyle: { width: 2, color: '#22c55e' },
        },
        {
          name: 'F_bo (central)',
          type: 'line',
          data: times_s.map((t, i) => [t, f_bo_values[i]]),
          symbol: 'circle',
          symbolSize: 4,
          lineStyle: { width: 2, color: '#f59e0b', type: 'dashed' },
        },
      ],
      dataZoom: [
        { type: 'inside', xAxisIndex: 0 },
        {
          type: 'slider',
          xAxisIndex: 0,
          height: 20,
          bottom: 10,
          borderColor: 'rgba(71, 85, 105, 0.3)',
          backgroundColor: 'rgba(15, 23, 42, 0.5)',
          fillerColor: 'rgba(59, 130, 246, 0.2)',
          handleStyle: { color: '#3b82f6' },
          textStyle: { color: '#94a3b8', fontSize: 10 },
        },
      ],
      animation: true,
      animationDuration: 800,
    };
  }, [result, title]);

  return <BaseChart option={option} height={height} />;
};

export default CerebralFlowChart;
