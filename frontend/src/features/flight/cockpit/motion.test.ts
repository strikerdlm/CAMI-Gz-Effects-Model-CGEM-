import { expect, test } from 'vitest'
import {
  acceleration,
  airspeed,
  altimeter,
  angle,
  coordinatorRate,
  prepareInstruments,
  rad,
  vertical,
  type Airframe,
} from './motion'

function frame(t_s: number, state: Partial<Airframe> = {}): Airframe {
  return {
    t_s,
    quaternion: [0, 0, 0, 1],
    velocity_mps: [80, 0, 0],
    heading_deg: 0,
    pitch_deg: 0,
    roll_deg: 0,
    vertical_speed_fpm: 0,
    ias_kts: 150,
    gz: 1,
    controls: { aileron_deg: 0, elevator_deg: 0, rpm: 2000 },
    ...state,
  }
}

test('needle angles use the printed scales and physical stops', () => {
  expect(angle(airspeed, 140)).toBe(195)
  expect(angle(airspeed, 150)).toBe(212.5)
  expect(angle(airspeed, 220)).toBe(310)
  expect(angle(acceleration, -8)).toBe(-108)
  expect(angle(acceleration, 1)).toBe(18)
  expect(angle(acceleration, 10)).toBe(180)
  expect([-8000, -2000, 0, 2000, 8000].map((n) => angle(vertical, n))).toEqual([-264, -180, -90, 0, 84])
})

test('three independent altimeter hands wrap at different decades', () => {
  expect(altimeter(12500)).toEqual([180, 90, 45])
  expect(altimeter(-500)[0]).toBe(180)
  expect(altimeter(10000)).toEqual([0, 0, 36])
})

test('yaw crosses north in either quaternion hemisphere and roll contributes to the rate gyro', () => {
  const yaw = (degrees: number, sign = 1): Airframe['quaternion'] => [
    0,
    0,
    sign * Math.sin((degrees * rad) / 2),
    sign * Math.cos((degrees * rad) / 2),
  ]
  const a = frame(0, { quaternion: yaw(359) })
  for (const sign of [-1, 1]) {
    expect(coordinatorRate(a, frame(1, { quaternion: yaw(2, sign) }))).toBeCloseTo(3, 9)
  }
  const roll = frame(1, { quaternion: [Math.sin(5 * rad), 0, 0, Math.cos(5 * rad)] })
  expect(coordinatorRate(frame(0), roll)).toBeCloseTo(10 / Math.sqrt(3), 9)
})

test('VSI delay and G telltales survive random access without seeing the future', () => {
  const a = frame(0),
    b = frame(7.5, { gz: 5, vertical_speed_fpm: 1000 }),
    c = frame(8, { gz: -2 })
  const read = prepareInstruments([a, b, c])
  const sample = frame(3.75, { gz: 3, vertical_speed_fpm: 500 })
  const before = read(sample, 6000, 1013.25)
  expect(before.maximum).toBe(3)
  expect(read(b, 6000, 1013.25).vsi).toBeCloseTo(950.213, 3)
  expect(read(c, 6027, 1014.25)).toMatchObject({
    maximum: 5,
    minimum: -2,
    ballValid: false,
    feet: 6027,
    hpa: 1014.25,
  })
  expect(read(sample, 6000, 1013.25)).toEqual(before)
  expect(read(a, 6000, 1013.25)).toMatchObject({ maximum: 1, minimum: 1, vsi: 0 })
  expect(() => prepareInstruments([a, a])).toThrow(/increasing/)
})

test('ball opposes lateral specific force, vertical heading is flagged, then recovers', () => {
  const a = frame(0, { heading_deg: 273 }),
    b = frame(1, { velocity_mps: [80, 2, 0], pitch_deg: 90, heading_deg: 90 })
  const c = frame(2, { heading_deg: 95 })
  const read = prepareInstruments([a, b, c])
  expect(read(b, 0, 1013).ball).toBeLessThan(-0.9)
  expect(read(b, 0, 1013)).toMatchObject({ heading: 273, headingValid: false })
  expect(read(c, 0, 1013)).toMatchObject({ heading: 95, headingValid: true })
})
