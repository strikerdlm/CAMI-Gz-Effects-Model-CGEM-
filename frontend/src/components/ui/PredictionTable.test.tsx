import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { TargetPrediction } from '../../services/types';
import { PredictionTable } from './PredictionTable';

const targets: TargetPrediction[] = [
  {
    target: 'time_to_gloc_s',
    censored: true,
    point: 7.5,
    lo: 6,
    hi: 9,
    event_probability: 0.2,
    expected_time_s: 1.5,
  },
  {
    target: 'hlap_min',
    censored: false,
    point: 82,
    lo: 78,
    hi: 86,
  },
];

describe('PredictionTable target semantics', () => {
  afterEach(cleanup);

  it('distinguishes conditional event time from continuous point estimates', () => {
    render(<PredictionTable targets={targets} />);

    expect(screen.getByRole('columnheader', { name: 'Point estimate' })).toBeTruthy();
    expect(screen.getByText('Conditional time if event occurs')).toBeTruthy();
    expect(screen.getByText('Direct surrogate output')).toBeTruthy();
  });

  it('labels actual intervals and does not assume a scope for legacy results', () => {
    render(<PredictionTable targets={[
      { target: 'hlap_min', censored: false, point: 4, lo: 3, hi: 5,
        interval_calibration: {scope: 'category', n_calibration: 20, category_n_calibration: 20,
          nominal_coverage: 0.95, eligibility: 'finite_scores'} },
      { target: 'time_to_greyout_s', censored: true, point: 4, lo: 3, hi: 5,
        interval_calibration: {scope: 'global', n_calibration: 40, category_n_calibration: 18,
          nominal_coverage: 0.95, eligibility: 'event_positive_finite_scores'} },
      { target: 'time_to_blackout_s', censored: true, point: 4, lo: null, hi: null,
        interval_calibration: {scope: 'unavailable', n_calibration: null, category_n_calibration: null,
          nominal_coverage: null, eligibility: 'event_positive_finite_scores'} },
      { target: 'c_bank_min', censored: false, point: 4, lo: 3, hi: 5 },
    ]} />);
    expect(screen.getByText('Category calibration · n=20')).toBeTruthy();
    expect(screen.getByText('Pooled calibration · n=40')).toBeTruthy();
    expect(screen.getByText('Interval unavailable')).toBeTruthy();
    expect(screen.getByText('Calibration scope not reported')).toBeTruthy();
  });
});
