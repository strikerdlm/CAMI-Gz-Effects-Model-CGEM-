import { describe, expect, it } from 'vitest';
import { MANEUVERS, MANEUVERS_BY_ID } from '../data/maneuvers';
import { buildTimeSeries, calculateProfileStats } from './calculations';

describe('catalog exposure', () => {
  it('shares the requested clock and signed endpoints across all profiles', () => {
    expect(MANEUVERS).toHaveLength(72);
    expect(MANEUVERS.filter(m => m.input_kind === 'rate_g_per_s')).toHaveLength(7);
    for (const m of MANEUVERS) {
      const { times, gValues } = buildTimeSeries(m.samples);
      expect(gValues[0]).toBe(1);
      expect(times.at(-1)).toBeCloseTo(m.total_duration_s, 8);
      expect(m.samples.every((s, i) => !i || s.start_nz === m.samples[i - 1].nz)).toBe(true);
    }
    const sample = MANEUVERS_BY_ID.outside_inside_vert8;
    const stats = calculateProfileStats(sample.samples);
    expect(stats.total_duration_s).toBe(42);
    expect(stats.max_negative_g).toBeCloseTo(-4.2);
    expect(stats.max_positive_g).toBe(6);
    expect(stats.negative_g_dose).toBeCloseTo(34.8785289);
  });
});
