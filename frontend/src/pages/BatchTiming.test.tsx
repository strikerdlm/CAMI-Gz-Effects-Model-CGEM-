import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PredictionResponse, TargetPrediction } from '../services/types';
import BatchPage from './BatchPage';

const sweep = vi.hoisted(() => ({ results: [] as PredictionResponse[] }));
vi.mock('../data/maneuvers', () => ({ MANEUVERS_BY_ID: { A: {}, B: {}, C: {}, D: {} } }));
vi.mock('../services/cgemApi', () => ({
  useVersion: () => ({ isLoading: true }),
  useSweep: () => ({ data: sweep }),
  cgemApiBaseURL: 'synthetic',
}));

afterEach(cleanup);

function target(fields: Partial<TargetPrediction> = {}): TargetPrediction {
  return {
    target: 'time_to_greyout_s', censored: true, point: 2, event_probability: 0.3,
    lo: 1.5, hi: 3,
    interval_calibration: {
      scope: 'category', n_calibration: 23, category_n_calibration: 23,
      nominal_coverage: 0.925, eligibility: 'event_positive_finite_scores',
    },
    ...fields,
  };
}

function show(targets: TargetPrediction[][], ids = ['A', 'B', 'C', 'D']) {
  sweep.results = ids.map<PredictionResponse>((id, i) => ({
    resolved_maneuver: id, targets: targets[i] ?? [], calibration_scope: 'category',
    maneuver_category: 'synthetic', ood: id === 'B' || id === 'D',
    in_envelope: id === 'A' || id === 'C', ood_score: 1,
    model_version: 'test', cgem_binary_sha256: 'test', source: 'synthetic',
  })).reverse();
  render(<MemoryRouter><BatchPage /></MemoryRouter>);
}

function cells(id: string) {
  const row = screen.getByText(id).closest('tr')!;
  return Array.from(row.cells, (cell) => cell.textContent?.replace(
    cell.querySelector('.sr-only')?.textContent ?? '', '',
  ));
}

describe('batch timing evidence (synthetic)', () => {
  it('keeps provenance, scores and independent OOD labels across all sorts', () => {
    const unavailable = target({ lo: null, hi: null, interval_calibration: {
      ...target().interval_calibration!, scope: 'unavailable',
    } });
    show([
      [target()],
      [target({ lo: -0.05, hi: 4, interval_calibration: {
        ...target().interval_calibration!, scope: 'global', n_calibration: 47,
      } })],
      [unavailable],
      [target({ target: 'hlap_min' }), unavailable],
    ]);
    const sort = screen.getByRole('combobox');
    for (const value of ['gloc', 'ood', 'profile', 'blackout', 'greyout']) {
      fireEvent.change(sort, { target: { value } });
      expect(screen.getByText('Greyout: 2/4')).toBeTruthy();
      expect(screen.getByText('Blackout: 0/4')).toBeTruthy();
      expect(screen.getByText('G-LOC: 0/4')).toBeTruthy();
      expect(screen.getAllByText('OOD')).toHaveLength(2);
      expect(cells('A').slice(1, 4)).toEqual(['in envelope', '30%', '2.00s[1.5, 3] sCategory · n=23 · 92.5% nominal']);
      expect(cells('B').slice(1, 4)).toEqual(['OOD', '30%', '2.00s[-0.05, 4] sPooled · n=47 · 92.5% nominal']);
      expect(cells('C').slice(1, 4)).toEqual(['in envelope', '30%', '2.00sInterval unavailable']);
      expect(cells('D').slice(1, 4)).toEqual(['OOD', '30%', '2.00sInterval unavailable']);
    }
  });

  it('retains legacy bounds without inferring provenance, counts all requested rows', () => {
    show([
      [target({ interval_calibration: null })],
      [target({ lo: null, hi: null, interval_calibration: undefined })],
      [target({ target: 'time_to_blackout_s', interval_calibration: {
        ...target().interval_calibration!, scope: 'global', nominal_coverage: null, n_calibration: null,
      } })],
      [target(), target(), target({ target: 'time_to_gloc_s' })],
    ]);
    expect(cells('A')[3]).toBe('2.00s[1.5, 3] sSource not reported');
    expect(cells('B')[3]).toContain('Interval not reported');
    expect(cells('C')[3]).toContain('Target missing');
    expect(cells('C')[5]).toBe('2.00s[1.5, 3] sPooled');
    expect(cells('D').slice(2, 4)).toEqual(['—', '—Duplicate target']);
    expect(cells('D')[7]).toContain('[1.5, 3] s');
    expect(screen.getByText('Greyout: 1/4').parentElement?.textContent)
      .toContain('0 unavailable · 1 not reported · 1 missing · 1 inconsistent');
    expect(screen.getByText('Blackout: 1/4')).toBeTruthy();
    expect(screen.getByText('G-LOC: 1/4')).toBeTruthy();
  });

  it('withholds partial, reversed, nonfinite or contradictory bounds, not probability', () => {
    show([
      [target({ lo: null }), target({ target: 'time_to_gloc_s', hi: Infinity })],
      [target({ hi: 1 }), target({ target: 'time_to_blackout_s', point: NaN })],
      [target({ lo: null, hi: null })],
      [target({ interval_calibration: { ...target().interval_calibration!, scope: 'unavailable' } })],
    ]);
    expect(screen.getByText('Greyout: 0/4')).toBeTruthy();
    expect(screen.getAllByText('Inconsistent interval')).toHaveLength(6);
    expect(screen.getAllByText('30%')).toHaveLength(6);
    expect(screen.getByRole('table').textContent).not.toMatch(/\[|Infinity|NaN/);
  });

  it('keeps raw precision accessible, preserving negative signs and ignoring null entries', () => {
    show([
      [target({ lo: -0.0539192347123, hi: 4.152630853894 })],
      [target({ lo: -0.000009 })],
      [null as unknown as TargetPrediction],
    ]);
    expect(cells('A')[3]).toContain('[-0.05392, 4.153] s');
    expect(screen.getByText('Reported bounds: [-0.0539192347123, 4.152630853894] s')).toBeTruthy();
    expect(cells('B')[3]).toContain('[-0.000009, 3] s');
    expect(cells('C')[3]).toContain('Target missing');
  });

  it.each(['ABC', 'ABCDE', 'ABCC', 'ABCX'])('rejects mismatched responses: %s', (ids) => {
    show(ids.split('').map(() => [target()]), ids.split(''));
    expect(screen.getByRole('alert').textContent).toContain('withheld');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('Timing intervals reported')).toBeNull();
  });
});
