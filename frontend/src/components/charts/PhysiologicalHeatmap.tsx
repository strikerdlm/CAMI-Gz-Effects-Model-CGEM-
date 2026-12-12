import React, { useMemo } from 'react';
import type { CustomSeriesRenderItem } from 'echarts';
import { BaseChart, type ChartOption } from './BaseChart';
import type { StateFlag, StateSummary } from '../../utils/cgemStates';

interface PhysiologicalHeatmapProps {
  summary: StateSummary;
  title?: string;
  height?: number;
}

const STATES = [
  { name: 'Baseline', color: '#467c99' },
  { name: 'Loss', color: '#ff866f' },
  { name: 'Recovered', color: '#5fd9c0' },
] as const;

type Segment = [number, number, number, StateFlag];

// Native rows are unevenly spaced. Draw to scale instead of allocating
// one fixed-width cell per sample. A diamond denotes a terminal change.
const drawSegment: CustomSeriesRenderItem = (_, api) => {
  const row = Number(api.value(2));
  const [x, y] = api.coord([Number(api.value(0)), row]);
  const [end] = api.coord([Number(api.value(1)), row]);
  const height = Math.abs(api.coord([0, 1])[1] - api.coord([0, 0])[1]) * 0.67;
  const style = { fill: STATES[Number(api.value(3))].color };
  if (end === x) {
    return {
      type: 'polygon',
      shape: { points: [[x, y - 6], [x + 5, y], [x, y + 6], [x - 5, y]] },
      style,
    };
  }
  return {
    type: 'rect',
    shape: { x, y: y - height / 2, width: end - x, height },
    style,
  };
};

export const PhysiologicalHeatmap: React.FC<PhysiologicalHeatmapProps> = ({
  summary,
  title = 'Physiological State Timeline',
  height = 300,
}) => {
  const option = useMemo<ChartOption>(() => ({
    backgroundColor: 'transparent',
    title: {
      text: title,
      left: 'center',
      top: 10,
      textStyle: { color: '#f1f5f9', fontSize: 16 },
    },
    legend: {
      top: 42,
      selectedMode: false,
      icon: 'roundRect',
      textStyle: { color: '#c4d2e0', fontSize: 11 },
    },
    tooltip: {
      trigger: 'item',
      confine: true,
      backgroundColor: 'rgba(15, 23, 42, 0.95)',
      borderColor: 'rgba(71, 85, 105, 0.5)',
      textStyle: { color: '#f1f5f9' },
      formatter: ({ value }: { value: Segment }) => {
        const [start, end, row, flag] = value;
        const time = start === end ? `${start.toFixed(3)} s` : `${start.toFixed(3)}–${end.toFixed(3)} s`;
        return `${summary.channels[row].name} · ${STATES[flag].name}<br/>${time}`;
      },
    },
    grid: { left: 76, right: 32, top: 80, bottom: 52 },
    xAxis: {
      type: 'value',
      min: 0,
      max: summary.duration || 1,
      name: 'Time (s)',
      nameLocation: 'middle',
      nameGap: 30,
      nameTextStyle: { color: '#94a3b8' },
      axisLabel: { color: '#94a3b8', hideOverlap: true },
      splitLine: { lineStyle: { color: '#273747' } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: summary.channels.map(c => c.name),
      axisLabel: { color: '#e2e8f0' },
      axisTick: { show: false },
      axisLine: { show: false },
    },
    series: STATES.map(({ name, color }, flag) => ({
      type: 'custom',
      name,
      itemStyle: { color },
      renderItem: drawSegment,
      encode: { x: [0, 1], y: 2 },
      data: summary.channels.flatMap((channel, row) =>
        channel.spans.filter(span => span.flag === flag)
          .map((span): Segment => [span.start, span.end, row, span.flag])
      ),
    })),
    animation: false,
  }), [summary, title]);

  return (
    <>
      <BaseChart option={option} height={height} />
      <p className="text-xs text-surface-400">
        Native flags begin at {summary.first.toFixed(3)} s. A diamond marks a change at the endpoint.
      </p>
    </>
  );
};

export default PhysiologicalHeatmap;
