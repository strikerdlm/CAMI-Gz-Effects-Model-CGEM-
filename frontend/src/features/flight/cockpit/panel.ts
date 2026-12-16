/** Coordinates digitized from N251EC, rectified to a front elevation.
 * x to the right of centre, y down from the crown. 2 drawing units per nominal mm.
 * Size is a visual estimate, not an as-built drawing. */
export const gauges = {
  usb: [-392, 195, 66],
  asi: [-209, 128, 91],
  attitude: [0, 128, 91],
  alt: [209, 128, 91],
  compass: [392, 195, 65],
  load: [-579, 373, 91],
  vor: [-390, 371, 91],
  turn: [-197, 347, 89],
  heading: [0, 347, 89],
  vsi: [197, 347, 89],
  fuel: [390, 371, 87],
  tach: [577, 371, 85],
  leftTank: [-277, 618, 51],
  rightTank: [-137, 618, 51],
  monitor: [148, 612, 49],
  amps: [261, 612, 42],
  oil: [413, 593, 78],
} as const
export type Gauge = keyof typeof gauges
export const ids = Object.keys(gauges) as Gauge[]
export const crown = [
  [-700, 474],
  [-700, 344],
  [-696, 320],
  [-686, 303],
  [-334, 22],
  [-308, 7],
  [-279, 0],
  [279, 0],
  [308, 7],
  [334, 22],
  [686, 303],
  [696, 320],
  [700, 344],
  [700, 474],
] as const
export const shelf = [
  [-571, 474],
  [571, 474],
  [571, 668],
  [555, 687],
  [-555, 687],
  [-571, 668],
] as const
export const consoleProfile = [
  [-270, 687],
  [267, 687],
  [194, 988],
  [181, 998],
  [-181, 998],
  [-194, 988],
] as const
export const panels = [crown, shelf, consoleProfile]
export const switches = [
  'MASTER',
  'AUTO PILOT',
  'VOLTAGE',
  'BOOST P',
  'NAV LIGHT',
  'STROBE',
  'AVIONICS',
  'PEDAL L',
  'PEDAL R',
  'SMOKE',
  'REFILL',
]
export const toggleX = (i: number) => -260 + i * 51
export const breakers = [-410, -376, -342, 324, 358, 392, 525, 557]
export const bolts = [
  [-635, 305],
  [-506, 220],
  [-367, 104],
  [-114, 42],
  [114, 42],
  [367, 104],
  [506, 220],
  [635, 305],
  [-674, 449],
  [674, 449],
  [-453, 487],
  [453, 487],
  [-529, 642],
  [527, 637],
]
export const scale = 0.0005
