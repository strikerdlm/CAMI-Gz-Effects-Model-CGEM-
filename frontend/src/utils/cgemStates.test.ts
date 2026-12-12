import { describe, expect, it } from 'vitest';
import { adaptCgemRun } from '../services/runCgemAdapter';
import type { CGEMRunResponse } from '../services/types';
import { stateSpans, summarizeStates } from './cgemStates';

const run: CGEMRunResponse = {
  maneuver: 'synthetic',
  pilot_profile: 'custom',
  duration_s: 6.25,
  time_to_greyout_s: 1.125,
  time_to_blackout_s: 3,
  time_to_gloc_s: 1.5,
  data: {
    'Time(s)': [0.999, 1.125, 1.5, 2, 3, 4.5, 5],
    G: [1, 1, 1, 1, 1, 1, 1],
    G_eff: [1, 1, 1, 1, 1, 1, 1],
    'HLAP(mmHg)': [90, 91, 92, 93, 94, 95, 96],
    'F_con(dl/min)': [20, 21, 22, 23, 24, 25, 26],
    'F_vis(dl/min)': [10, 11, 12, 13, 14, 15, 16],
    'F_bo(dl/min)': [30, 31, 32, 33, 34, 35, 36],
    'c_bank(s)': [7, 1, 0, 7, 7, 7, 0],
    'bo_bank(s)': [5, 3, 2, 1, 0, 5, 5],
    Conscious: [0, 0, 1, 2, 2, 2, 1],
    Greyout: [0, 1, 1, 1, 1, 2, 2],
    Blackout: [0, 0, 0, 0, 1, 2, 2],
  },
};

describe('native CGEM timeline', () => {
  it('preserves all three states and the peripheral and central flow columns', () => {
    const result = adaptCgemRun(run);
    expect(result.flags_n2).toEqual(run.data.Conscious);
    expect(result.flags_ne2).toEqual(run.data.Greyout);
    expect(result.flags_non2).toEqual(run.data.Blackout);
    expect(result.f_vis_values).toEqual(run.data['F_vis(dl/min)']);
    expect(result.f_bo_values).toEqual(run.data['F_bo(dl/min)']);
    expect(result.duration_s).toBe(6.25);
  });

  it('uses loss flags, elapsed seconds, and the union of overlapping windows', () => {
    const summary = summarizeStates(adaptCgemRun(run))!;
    expect(summary.first).toBe(0.999);
    expect(summary.observed).toBeCloseTo(6.25 - 0.999);
    const [greyout, blackout, gloc] = summary.channels;
    expect(gloc.spans).toEqual([
      { flag: 0, start: 0.999, end: 1.5 },
      { flag: 1, start: 1.5, end: 2 },
      { flag: 2, start: 2, end: 5 },
      { flag: 1, start: 5, end: 6.25 },
    ]);
    expect(gloc.lossSeconds).toBe(1.75);
    expect(greyout.lossSeconds).toBe(3.375);
    expect(blackout.lossSeconds).toBe(1.5);
    expect(summary.anyLossSeconds).toBe(3.375 + 1.25);
  });

  it('retains brief events and a terminal change without extrapolation', () => {
    expect(stateSpans([0.14, 0.141, 0.999], [1, 2, 1], 0.999)).toEqual([
      { flag: 1, start: 0.14, end: 0.141 },
      { flag: 2, start: 0.141, end: 0.999 },
      { flag: 1, start: 0.999, end: 0.999 },
    ]);
    const many = stateSpans(Array.from({ length: 40 }, (_, i) => i / 100),
      Array.from({ length: 40 }, (_, i) => i % 2 ? 2 : 1), 0.4);
    expect(many.filter(s => s.flag === 1)).toHaveLength(20);
  });

  it('rejects incomplete, out-of-domain and non-monotonic data', () => {
    const result = adaptCgemRun(run);
    expect(summarizeStates({ ...result, flags_ne2: [] })).toBeNull();
    expect(summarizeStates({ ...result, duration_s: 3 })).toBeNull();
    expect(stateSpans([0, 0], [1, 0], 1)).toEqual([]);
    expect(stateSpans([0, 0.5], [0, 3], 1)).toEqual([]);
    expect(stateSpans([1, 0.5], [0, 1], 2)).toEqual([]);
    expect(stateSpans([NaN], [0], 1)).toEqual([]);
    expect(stateSpans([0], [0], Infinity)).toEqual([]);
  });
});
