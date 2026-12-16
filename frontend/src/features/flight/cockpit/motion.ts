/** Body axes forward, right, down. Quaternion maps body into north, east, down.
 * Instrument angles are clockwise degrees from the 12 o'clock position. */
export interface Airframe {
  t_s: number
  quaternion: readonly [number, number, number, number]
  velocity_mps: readonly [number, number, number]
  heading_deg: number
  roll_deg: number
  pitch_deg: number
  vertical_speed_fpm: number
  ias_kts: number
  gz: number
  controls: { aileron_deg: number; elevator_deg: number; rpm: number }
}

export const rad = Math.PI / 180
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
export const wrap = (x: number) => ((x % 360) + 360) % 360

// Angular anchors read from the photo. Keep dial engraving and motion on the same scale.
export const airspeed = [
  [0, 0],
  [40, 17],
  [60, 46],
  [80, 84],
  [100, 122],
  [120, 158],
  [140, 195],
  [160, 230],
  [180, 260],
  [200, 287],
  [220, 310],
  [240, 327],
  [260, 343],
] as const
export const acceleration = [
  [-6, -108],
  [-4, -71],
  [-2, -35],
  [0, 0],
  [2, 36],
  [4, 72],
  [6, 108],
  [8, 144],
  [10, 180],
  [12, 216],
] as const
export const vertical = [
  [-4000, -264],
  [-3000, -222],
  [-2000, -180],
  [-1000, -135],
  [0, -90],
  [1000, -45],
  [2000, 0],
  [3000, 42],
  [4000, 84],
] as const
export function angle(scale: readonly (readonly [number, number])[], value: number) {
  if (value <= scale[0][0]) return scale[0][1]
  for (let i = 1; i < scale.length; i++) {
    const [x0, a] = scale[i - 1],
      [x1, b] = scale[i]
    if (value <= x1) return a + (b - a) * ((value - x0) / (x1 - x0))
  }
  return scale[scale.length - 1][1]
}

export function altimeter(feet: number) {
  return [1000, 10000, 100000].map((period) => wrap((feet * 360) / period))
}

// Left-invariant rotation increment. No Euler subtraction across north or a loop apex.
export function coordinatorRate(a: Airframe, b: Airframe) {
  const [x, y, z, w] = a.quaternion,
    [i, j, k, l] = b.quaternion
  const p = w * i - x * l - y * k + z * j
  const q = w * j + x * k - y * l - z * i
  const r = w * k - x * j + y * i - z * l
  const s = w * l + x * i + y * j + z * k
  const n = Math.hypot(p, q, r)
  if (n < 1e-12) return 0
  const gain = (2 * Math.atan2(n, Math.abs(s)) * (s < 0 ? -1 : 1)) / (n * rad * (b.t_s - a.t_s))
  // Illustrative 30° cant. Yaw sets the steady standard-rate reference.
  return (r + Math.tan(30 * rad) * p) * gain
}

function ballTarget(a: Airframe, b: Airframe) {
  // Specific force along body-right, using the mean attitude over the interval.
  const sign = a.quaternion.reduce((v, n, i) => v + n * b.quaternion[i], 0) < 0 ? -1 : 1
  const sum = a.quaternion.map((v, i) => v + sign * b.quaternion[i])
  const len = Math.hypot(...sum)
  const [x, y, z, w] = sum.map((n) => n / len)
  const right = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)]
  const dt = b.t_s - a.t_s
  const lateral = right.reduce(
    (v, n, i) => v + n * ((b.velocity_mps[i] - a.velocity_mps[i]) / dt - (i === 2 ? 9.80665 : 0)),
    0,
  )
  return clamp(-lateral / (9.80665 * Math.max(0.1, b.gz) * 0.14), -1, 1)
}

interface History {
  maximum: number
  minimum: number
  vsi: number
  turn: number
  ball: number
  heading: number
}
function step(prev: History, a: Airframe, b: Airframe): History {
  const dt = b.t_s - a.t_s
  if (!(dt > 0)) throw Error('Expected increasing CGEM frame times')
  const lag = (start: number, target: number, tau: number) =>
    start + (target - start) * -Math.expm1(-dt / tau)
  return {
    maximum: Math.max(prev.maximum, b.gz),
    minimum: Math.min(prev.minimum, b.gz),
    // 95% of a step in 7.5 s. The adjacent EFIS continues to show instantaneous rate.
    vsi: lag(prev.vsi, b.vertical_speed_fpm, 2.5),
    turn: lag(prev.turn, clamp(coordinatorRate(a, b), -5, 5), 0.32),
    ball: lag(prev.ball, b.gz > 0.1 ? ballTarget(a, b) : 0, 0.2),
    heading: Math.abs(b.pitch_deg) > 86 ? prev.heading : b.heading_deg,
  }
}

/** Prefix states keep pause, arbitrary seek, reverse playback and MP4 reproducible. */
export function prepareInstruments(frames: readonly Airframe[]) {
  if (!frames.length) throw Error('No flight frames')
  const a = frames[0]
  const states: History[] = [
    {
      minimum: a.gz,
      maximum: a.gz,
      turn: 0,
      vsi: a.vertical_speed_fpm,
      ball: 0,
      heading: a.heading_deg,
    },
  ]
  for (let i = 1; i < frames.length; i++) states.push(step(states[i - 1], frames[i - 1], frames[i]))
  return (f: Airframe, feet: number, hpa: number) => {
    let i = 0,
      end = frames.length
    while (end > i + 1) {
      const mid = (i + end) >>> 1
      if (frames[mid].t_s > f.t_s) end = mid
      else i = mid
    }
    const h = f.t_s > frames[i].t_s && i + 1 < frames.length ? step(states[i], frames[i], f) : states[i]
    return {
      ...h,
      feet,
      hpa,
      heading: wrap(h.heading),
      headingValid: Math.abs(f.pitch_deg) <= 86,
      pitch: f.pitch_deg,
      bank: f.roll_deg,
      g: f.gz,
      knots: f.ias_kts,
      rpm: Math.round(f.controls.rpm),
      ballValid: f.gz > 0.1,
      // Right roll input moves the grip right. Negative elevator is trailing-edge up.
      stickRight: clamp(f.controls.aileron_deg / 30, -1, 1) * 12,
      stickAft: clamp(-f.controls.elevator_deg / 25, -1, 1) * 10,
    }
  }
}
export type Reading = ReturnType<ReturnType<typeof prepareInstruments>>
