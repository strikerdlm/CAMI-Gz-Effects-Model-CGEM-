// Verify the N251EC instrument geometry with the locked Three.js release.
import * as THREE from 'three'
import { expect, test } from 'vitest'
import { buildPanel } from './model'
import { prepareInstruments, rad, type Airframe } from './motion'
import { gauges, ids, scale } from './panel'

const skins = {
  panel: new THREE.Texture(),
  glass: new THREE.Texture(),
  windows: new THREE.Texture(),
  horizon: new THREE.Texture(),
}
test('instrument rims do not intersect', () => {
  ids.forEach((id, i) => {
    const [x, y, r] = gauges[id]
    for (const other of ids.slice(i + 1)) {
      const [u, v, s] = gauges[other]
      expect(Math.hypot(x - u, y - v), id + ' / ' + other).toBeGreaterThan(r + s)
    }
  })
})

test.each([32, 64, 96])('finite indexed and merged geometry at %i segments', (segments) => {
  const { root } = buildPanel(skins, segments)
  let triangles = 0,
    draws = 0
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return
    const g: THREE.BufferGeometry = obj.geometry
    const positions = g.getAttribute('position')
    for (const attribute of Object.values(g.attributes)) {
      expect(attribute.count).toBe(positions.count)
      expect(attribute.array.every(Number.isFinite)).toBe(true)
    }
    if (g.index) expect(g.index.array.every((index) => index < positions.count)).toBe(true)
    const n = g.index?.count ?? positions.count
    expect(n % 3).toBe(0)
    triangles += n / 3
    draws++
  })
  expect(draws).toBeLessThan(50)
  expect(triangles).toBeLessThan(180000)
  expect(new THREE.Box3().setFromObject(root).isEmpty()).toBe(false)
  expect(root.scale.x).toBe(scale)
  console.log({ segments, draws, triangles })
})

test('hands pivot at instrument centres, gyro banks opposite aircraft, live altimeter follows QNH', () => {
  const { root, set } = buildPanel(skins)
  const a: Airframe = {
    t_s: 0,
    quaternion: [0, 0, 0, 1],
    velocity_mps: [80, 0, 0],
    heading_deg: 270,
    pitch_deg: 15,
    roll_deg: 60,
    vertical_speed_fpm: 2000,
    ias_kts: 140,
    gz: 4,
    controls: { aileron_deg: 30, elevator_deg: -25, rpm: 2480 },
  }
  const read = prepareInstruments([a])
  const pivot = (name: string) => root.getObjectByName(name)!
  set(read(a, 6000, 1013.25))
  expect(pivot('hundreds').rotation.z).toBeCloseTo(0)
  set(read(a, 6027, 1014.25))
  for (const [name, deg] of Object.entries({
    hundreds: -9.72,
    thousands: -216.972,
    asi: -195,
    load: -72,
    vsi: 0,
    'directional-gyro': 270,
    'gyro-gimbal': 60,
    'control-column': -12,
  }))
    expect(pivot(name).rotation.z / rad, name).toBeCloseTo(deg, 6)
  for (const id of ['asi', 'vsi', 'load'] as const) {
    expect(pivot(id).position.x).toBe(gauges[id][0])
    expect(pivot(id).position.y).toBe(-gauges[id][1])
  }
  expect(pivot('gyro-gimbal').rotation.x / rad).toBeCloseTo(15)
  expect(() => buildPanel(skins, 3)).toThrow(RangeError)
})
