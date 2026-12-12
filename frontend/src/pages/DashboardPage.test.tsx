import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MemoryRouter } from 'react-router-dom';
import type { ChartOption } from '../components/charts/BaseChart';
import { DashboardPage } from './DashboardPage';

const apiState = vi.hoisted(() => ({
  healthStatus: 'degraded',
  runData: undefined as unknown,
  mutate: vi.fn(),
  charts: new Map<string, ChartOption>(),
}));

vi.mock('../services/cgemApi', () => ({
  cgemApiBaseURL: 'http://localhost:8000',
  useHealth: () => ({ data: { status: apiState.healthStatus } }),
  useRunCgem: () => ({
    data: apiState.runData,
    variables: apiState.mutate.mock.lastCall?.[0],
    error: null,
    isError: false,
    isPending: false,
    mutate: apiState.mutate,
  }),
  useVersion: () => ({ data: undefined, isError: true, isLoading: false }),
  apiErrorMessage: (error: unknown) => String(error),
}));

vi.mock('../components/charts/BaseChart', () => ({
  BaseChart: ({ option }: { option: ChartOption }) => {
    apiState.charts.set(option.title.text, option);
    return null;
  },
}));

describe('Dashboard request and offline states', () => {
  afterEach(cleanup);

  beforeEach(() => {
    apiState.healthStatus = 'degraded';
    apiState.runData = undefined;
    apiState.mutate.mockClear();
    apiState.charts.clear();
  });

  it('opens the catalog maneuver referenced by a trace lesson', () => {
    apiState.healthStatus = 'ok';
    render(<MemoryRouter initialEntries={['/dashboard?id=hammerhead']}><DashboardPage /></MemoryRouter>);
    expect(apiState.mutate).toHaveBeenCalledWith(expect.objectContaining({
      maneuver: 'hammerhead',
      pilot: expect.objectContaining({
        gsuit_coverage_fraction: 0.6,
        gsuit_max_psi: 3,
        agsm_effectiveness: 0.45,
        countermeasures_label: 'suit_agsm',
      }),
    }));
  });

  it('does not submit an unknown profile as another maneuver', () => {
    apiState.healthStatus = 'ok';
    render(<MemoryRouter initialEntries={['/dashboard?id=invalid']}><DashboardPage /></MemoryRouter>);
    expect(screen.getByText(/Unknown maneuver/)).toBeTruthy();
    expect(apiState.mutate).not.toHaveBeenCalled();
  });

  it('draws the same irregular, overlapping event spans in every chart', () => {
    apiState.healthStatus = 'ok';
    const page = render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    apiState.runData = {
      maneuver: 'high_g_turn',
      pilot_profile: 'who_profile=2',
      duration_s: 4,
      time_to_greyout_s: 1.25,
      time_to_blackout_s: null,
      time_to_gloc_s: 1.5,
      data: {
        'Time(s)': [0.999, 1.25, 1.5, 2.25, 3], G: [1, 1, 1, 1, 1], G_eff: [1, 1, 1, 1, 1],
        'HLAP(mmHg)': [95, 94, 90, 92, 95],
        'F_con(dl/min)': [25, 20, 10, 15, 20],
        'F_vis(dl/min)': [15, 10, 5, 15, 16],
        'F_bo(dl/min)': [25, 22, 15, 25, 28],
        'c_bank(s)': [7, 3, 0, 7, 7], 'bo_bank(s)': [5, 4, 3, 4, 5],
        Conscious: [0, 0, 1, 2, 2], Greyout: [0, 1, 1, 1, 2], Blackout: [0, 0, 0, 0, 0],
      },
    };
    page.rerender(<MemoryRouter><DashboardPage /></MemoryRouter>);
    const chart = (name: string) => apiState.charts.get(name)!.series;
    expect(chart('Physiological State Timeline')[1].data).toEqual([
      [1.25, 3, 0, 1], [1.5, 2.25, 2, 1],
    ]);
    expect(chart('Integrated model response')[0].markArea.data).toMatchObject([
      [{ name: 'Greyout', xAxis: 1.25 }, { xAxis: 3 }],
      [{ name: 'G-LOC', xAxis: 1.5 }, { xAxis: 2.25 }],
    ]);
    expect(chart('Modeled loss duration')[0].data).toMatchObject([
      { value: 1.75 }, { value: 0 }, { value: 0.75 }, { value: 1.75 },
    ]);
    expect(chart('Exposure summary')[0].data[0].value[2]).toBe(1.75);
    expect(chart('G-Force Distribution')[0].data).toMatchObject([{ value: 5 }]);
    expect(screen.getByText(/Minimum 90.0 mmHg · range 5.0 mmHg/)).toBeTruthy();
  });

  it('does not present fixture physiology as authoritative CGEM output', () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);

    expect(screen.getByText(/CGEM results unavailable/i)).toBeTruthy();
    expect(screen.getByText(/No physiological result is shown/i)).toBeTruthy();
    expect(screen.queryByText('Sample peak G_eff')).toBeNull();
    expect(screen.queryByText('Model dynamics')).toBeNull();
  });

  it('does not display a cached authoritative result after health degrades', () => {
    apiState.runData = {
      maneuver: 'high_g_turn',
      pilot_profile: 'who_profile=2',
      duration_s: 0,
      time_to_greyout_s: null,
      time_to_blackout_s: null,
      time_to_gloc_s: null,
      data: {
        'Time(s)': [0], G: [1], G_eff: [1], 'HLAP(mmHg)': [100],
        'F_con(dl/min)': [1], 'F_vis(dl/min)': [1], 'F_bo(dl/min)': [1],
        'c_bank(s)': [7], 'bo_bank(s)': [7], Conscious: [1], Greyout: [0], Blackout: [0],
      },
    };

    render(<MemoryRouter><DashboardPage /></MemoryRouter>);

    expect(screen.getByText(/CGEM results unavailable/i)).toBeTruthy();
    expect(screen.queryByText('Sample peak G_eff')).toBeNull();
  });
});
