import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { acceleration, airspeed, altimeter, angle, rad, vertical, type Reading } from './motion'
import {
  bolts,
  breakers,
  crown,
  gauges,
  ids,
  panels,
  scale,
  switches,
  toggleX,
  type Gauge,
} from './panel'
import { textureBounds } from './paint'

export interface Skins {
  panel: THREE.Texture
  windows: THREE.Texture
  glass: THREE.Texture
  horizon: THREE.Texture
}
export const windows = ['attitude', 'heading', 'compass', 'tach', 'alt'] as const
const tau = Math.PI * 2

/** Artwork is painted once in panel coordinates. Moving parts have local origins. */
function uv(g: THREE.BufferGeometry, x: number, y: number, bounds = textureBounds) {
  const p = g.getAttribute('position'),
    t = g.getAttribute('uv')
  for (let i = 0; i < p.count; i++)
    t.setXY(
      i,
      (p.getX(i) + x - bounds.left) / bounds.width,
      1 - (y - p.getY(i) - bounds.top) / bounds.height,
    )
  return g
}

function profile(points: readonly (readonly [number, number])[]) {
  const s = new THREE.Shape()
  for (const [i, [x, y]] of points.entries()) {
    if (i === 0) s.moveTo(x, -y)
    else s.lineTo(x, -y)
  }
  s.closePath()
  return s
}
function ring(r: number, segments: number) {
  // Recess, sloped lip and sunlit aluminium edge. Repeat the first point to seal the section.
  const p = [
    [r - 10, 1],
    [r - 10, 15],
    [r - 9, 18],
    [r - 5, 20],
    [r - 2, 19],
    [r, 15],
    [r, 1],
    [r - 10, 1],
  ]
  return new THREE.LatheGeometry(
    p.map(([x, y]) => new THREE.Vector2(x, y)),
    segments,
  ).rotateX(Math.PI / 2)
}
function rod(a: number[], b: number[], r: number, sides = 12) {
  const u = new THREE.Vector3(...a),
    v = new THREE.Vector3(...b),
    d = v.clone().sub(u)
  return new THREE.CylinderGeometry(r, r, d.length(), sides)
    .applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()),
    )
    .translate(...u.lerp(v, 0.5).toArray())
}
function material(color: number, metalness = 0.1, roughness = 0.65) {
  return new THREE.MeshStandardMaterial({ color, metalness, roughness })
}
function basic(color: number) {
  return new THREE.MeshBasicMaterial({ color, toneMapped: false })
}

/** Collapse unmoving parts by finish without merging any operating pivots. */
function hardware(parent: THREE.Group) {
  const byFinish = new Map<THREE.Material, THREE.BufferGeometry[]>()
  function add(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
    g.translate(x, -y, z)
    if (!byFinish.has(m)) byFinish.set(m, [])
    const geometry = g.index ? g.toNonIndexed() : g
    if (g !== geometry) g.dispose()
    byFinish.get(m)!.push(geometry)
  }
  function finish() {
    for (const [m, parts] of byFinish) {
      const geo = mergeGeometries(parts)
      if (!geo) throw new Error('Incompatible cockpit geometry')
      for (const g of parts) g.dispose()
      const mesh = new THREE.Mesh(geo, m)
      mesh.name = parent.name + '-hardware-' + parent.children.length
      parent.add(mesh)
    }
    byFinish.clear()
  }
  return { add, finish }
}

export function buildPanel(skins: Skins, segments = 64) {
  if (!Number.isInteger(segments) || segments < 32 || segments > 96)
    throw new RangeError('Use 32–96 radial segments')
  const root = new THREE.Group()
  root.name = 'N251EC'
  root.scale.setScalar(scale)
  const { add, finish } = hardware(root)
  const graphite = material(0x242833, 0.35, 0.48),
    rubber = material(0x15171f, 0.05, 0.84)
  const steel = material(0xd9dcdf, 0.32, 0.31),
    nickel = material(0x797d88, 0.58, 0.36)
  const ivory = material(0xf5e9cf),
    charcoal = material(0x383f4c),
    black = basic(0x090b10)
  const silver = basic(0xeceeea),
    signal = basic(0xe94238),
    amber = basic(0xe7b54b)
  const paint = new THREE.MeshBasicMaterial({ map: skins.panel, toneMapped: false })
  const pane = new THREE.MeshBasicMaterial({
    map: skins.glass,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  })
  const dynamic = new THREE.MeshBasicMaterial({
    map: skins.windows,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  })
  const cylinder = (r: number, h: number, n = 16) =>
    new THREE.CylinderGeometry(r, r, h, n).rotateX(Math.PI / 2)
  const disc = (r: number) => new THREE.CircleGeometry(r, segments)
  function screw(x: number, y: number, r = 5, z = 2, chrome = false) {
    add(cylinder(r, 3, 12), chrome ? steel : graphite, x, y, z)
    if (chrome) add(new THREE.TorusGeometry(r - 1, 0.9, 5, 16), steel, x, y, z + 1.1)
    const slot = new THREE.BoxGeometry(r * 1.55, r * 0.28, 1).rotateZ(Math.cos(x * y) * 1.8)
    add(slot.clone().rotateZ(Math.PI / 2), black, x, y, z + 1.7)
    add(slot, black, x, y, z + 1.7)
  }
  function knob(x: number, y: number, r = 10, z = 12) {
    add(cylinder(r + 1, 8), nickel, x, y, z - 3)
    add(cylinder(r, 15, 24), rubber, x, y, z + 6)
    add(cylinder(r - 2, 1), charcoal, x, y, z + 14)
    add(new THREE.TorusGeometry(r - 1.2, 0.8, 5, 24), nickel, x, y, z + 14.5)
  }
  for (const [i, outline] of panels.entries()) {
    const shape = profile(outline)
    const mount = i === 0 ? 0 : i === 1 ? -6 : -14
    for (const id of ids) {
      const [x, y, r] = gauges[id]
      if (i !== (y < 474 ? 0 : 1)) continue
      const hole = new THREE.Path()
      hole.absarc(x, -y, r - 7, 0, tau, false)
      shape.holes.push(hole)
    }
    const thickness = 12
    const plate = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: false,
      curveSegments: segments / 2,
    })
    add(uv(plate, 0, 0), paint, 0, 0, mount - thickness)
  }
  // Rounded rim and the two padded braces disappearing towards the pilot.
  const rim = crown.map(([x, y]) => new THREE.Vector3(x, -y, -7))
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim), 104, 9, 10, false), charcoal)
  for (const s of [-1, 1]) {
    add(rod([s * 505, -486, 0], [s * 769, -683, 610], 27, 24), rubber)
    add(rod([s * 506, -486, 0], [s * 524, -500, 44], 29), nickel)
    add(rod([s * 530, -475, -30], [s * 469, -2200, 713], 20), ivory)
    add(rod([s * 694, -600, 160], [s * 365, -1180, 200], 16), nickel)
    add(rod([s * 688, -368, -24], [s * 1080, -640, 470], 29), charcoal)
    add(rod([s * 747, -641, 248], [s * 355, -416, -490], 21), rubber)
    add(new THREE.BoxGeometry(860, 2050, 30).rotateZ(s * 0.14), graphite, s * 858, 1472, -105)
    add(new THREE.BoxGeometry(540, 2050, 28).rotateZ(s * 0.08), rubber, s * 411, 1495, -165)
    add(rod([s * 662, -449, 0], [s * 1240, -449, 20], 32), charcoal)
    // Cockpit sill, trim, footwell ribs and braced lower crossmember.
    add(rod([s * 642, -422, -18], [s * 1330, -422, 25], 10), ivory)
    add(rod([s * 664, -432, 7], [s * 1330, -432, 52], 4), signal)
    add(rod([s * 365, -1180, 200], [s * 465, -1860, 395], 21), graphite)
    add(rod([s * 186, -696, -60], [s * 391, -1190, -40], 12), nickel)
    add(rod([s * 478, -640, -72], [s * 285, -1170, -67], 16), charcoal)
    add(new THREE.BoxGeometry(191, 54, 45).rotateX(-0.3), graphite, s * 337, 864, -37)
    for (let i = -3; i <= 3; i++)
      add(new THREE.BoxGeometry(4, 42, 4), nickel, s * 337 + i * 23, 864, -10)
    add(new THREE.BoxGeometry(275, 462, 30).rotateZ(s * 0.08), charcoal, s * 693, 745, -46)
    for (const y of [567, 634, 701, 768, 835, 902]) screw(s * 594, y, 6, -29, true)
    add(new THREE.BoxGeometry(210, 230, 165).rotateX(-0.12), rubber, s * 291, 1285, 65)
  }
  add(rod([-365, -1180, 200], [365, -1180, 200], 17), nickel)
  add(new THREE.BoxGeometry(122, 90, 70), graphite, 0, 1060, 151)
  add(new THREE.BoxGeometry(64, 179, 17), graphite, 642, 758, -21)
  add(rod([643, -805, -10], [631, -757, 104], 9), nickel)
  add(new THREE.SphereGeometry(24, 24, 12), rubber, 631, 757, 104)
  // Keep the dark footwell behind the framing on tall Split views.
  add(new THREE.BoxGeometry(7000, 6000, 40), rubber, 0, 3420, -270)
  for (const [x, y] of bolts) screw(x, y, 9, 2, true)

  function pivot(name: string, x: number, y: number, z: number, parent = root) {
    const g = new THREE.Group()
    g.name = name
    g.position.set(x, -y, z)
    parent.add(g)
    return g
  }
  const card = pivot('directional-gyro', 0, 347, 3)
  for (const id of ids) {
    const [x, y, r] = gauges[id]
    const z = y < 474 ? 0 : -6
    add(ring(r, segments), graphite, x, y, z)
    add(new THREE.TorusGeometry(r - 4, 1.35, 5, segments), nickel, x, y, z + 19)
    add(new THREE.TorusGeometry(r - 10, 0.9, 5, segments), rubber, x, y, z + 16)
    const face = uv(disc(r - 6), x, y)
    if (id === 'heading') card.add(new THREE.Mesh(face, paint))
    else add(face, paint, x, y, z + 2)
    if (id !== 'usb') add(disc(r - 10), pane, x, y, z + 17.5)
    if (r > 60)
      for (const side of [-1, 1])
        for (const dy of [-1, 1]) screw(x + side * r * 0.78, y + dy * r * 0.78, 5, z + 3)
    const tile = windows.findIndex((k) => k === id)
    if (tile >= 0) {
      const rect = { left: 0, top: 0, width: windows.length * 200, height: 200 }
      add(uv(disc(r - 10), 100 + tile * 200, 100, rect), dynamic, x, y, z + 8)
    }
  }
  // A compressed moving sphere fits entirely behind the fixed aircraft symbol.
  const bowl = pivot('gyro-case', 0, 128, 4)
  bowl.scale.z = 0.041
  const gyro = pivot('gyro-gimbal', 0, 0, 0, bowl)
  gyro.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(81, segments, segments / 2),
      new THREE.MeshBasicMaterial({ map: skins.horizon, toneMapped: false }),
    ),
  )
  const glassKey = pivot('ignition-tag', 335, 539, 29)
  for (const [x, y, r] of [
    [-640, 448, 12],
    [-452, 448, 12],
    [-68, 414, 12],
    [0, 213, 13],
    [99, 235, 10],
    [147, 201, 12],
  ])
    knob(x, y, r)
  for (const x of [-28, 0, 28]) knob(577 + x, 421, 6)
  for (const x of [-110, 116]) for (const y of [771, 851, 922]) knob(x, y, 12, 4)
  for (const y of [753, 847, 922]) {
    const h = y === 753 ? 112 : y === 847 ? 67 : 72
    const yy = y === 922 ? 922 : y === 847 ? 847.5 : 753
    add(new THREE.BoxGeometry(312, h + 2, 11), rubber, 0, yy, -8)
    add(uv(new THREE.PlaneGeometry(306, h), 0, yy), paint, 0, yy, -2)
  }
  for (const x of [-194, 191]) knob(x, 755, 9, 0)
  function toggle(x: number, y: number, up: boolean) {
    add(cylinder(12, 5, 6), steel, x, y, 3)
    add(cylinder(9, 4), nickel, x, y, 7)
    add(new THREE.TorusGeometry(9, 1.5, 6, 16), steel, x, y, 8)
    add(cylinder(6.6, 3), rubber, x, y, 10)
    const dy = up ? 12 : -13
    add(rod([x, -y, 11], [x, -y + dy, 32], 3.5), steel)
    add(new THREE.SphereGeometry(4.8, 10, 8), ivory, x, y - dy, 32)
  }
  switches.forEach((_, i) => {
    const x = toggleX(i)
    if (i === 2) {
      add(cylinder(12, 10), graphite, x, 461, 7)
      add(cylinder(8, 6), material(0x73140c), x, 461, 12)
    } else toggle(x, 461, i === 0 || i === 4 || i === 6)
    knob(x, 540, 10, 3)
  })
  toggle(-526, 280, true)
  for (const x of breakers) knob(x, 504, 10, 4)
  knob(556, 544, 11)
  add(cylinder(25, 13), graphite, 327, 531, 2)
  add(cylinder(18, 10), steel, 327, 531, 13)
  add(cylinder(12, 6), rubber, 327, 531, 19)
  add(new THREE.BoxGeometry(9, 20, 16).rotateZ(0.5), steel, 329, 535, 24)
  const ringTag = new THREE.Mesh(new THREE.TorusGeometry(15, 1.5, 6, 28), steel)
  ringTag.position.set(0, -12, 4)
  glassKey.add(ringTag)
  const tag = new THREE.Mesh(new THREE.BoxGeometry(11, 79, 4), signal)
  tag.position.set(0, -63, 5)
  glassKey.add(tag)
  const stick = pivot('control-column', 0, 1050, 188)
  const grip = hardware(stick)
  grip.add(rod([0, 0, 0], [0, 334, 0], 14, 20), graphite)
  grip.add(rod([0, 175, 0], [0, 317, 0], 22, 24), rubber)
  for (let i = 0; i < 5; i++) grip.add(rod([0, 310 + i * 6, 0], [0, 314 + i * 6, 0], 25, 24), charcoal)
  for (let i = 0; i < 4; i++) grip.add(new THREE.SphereGeometry(12, 12, 8), rubber, 16, -206 - i * 26, 0)
  grip.add(rod([0, 340, 0], [0, 349, 0], 20), steel)
  grip.add(rod([0, 349, 0], [0, 358, 0], 9), amber)
  grip.finish()

  function hand(
    id: Gauge,
    length: number,
    width: number,
    z: number,
    m: THREE.Material,
    name = id as string,
  ) {
    const [x, y] = gauges[id],
      h = pivot(name, x, y, z)
    const path = profile([
      [0, -length],
      [-width, -length * 0.65],
      [-width * 0.76, -8],
      [-width * 1.2, 14],
      [width * 1.2, 14],
      [width * 0.76, -8],
      [width, -length * 0.65],
    ])
    h.add(new THREE.Mesh(new THREE.ShapeGeometry(path), m))
    return h
  }
  const speed = hand('asi', 74, 3.2, 12, silver)
  const load = hand('load', 75, 3, 13, silver)
  const high = hand('load', 68, 1.75, 11, signal, 'maximum-g')
  const low = hand('load', 68, 1.75, 9, amber, 'minimum-g')
  const vsi = hand('vsi', 71, 3, 12, silver)
  const altitude = [
    hand('alt', 74, 2.4, 14, silver, 'hundreds'),
    hand('alt', 42, 5.6, 12, silver, 'thousands'),
    hand('alt', 70, 1.1, 10, silver, 'ten-thousands'),
  ]
  const flag = new THREE.Mesh(new THREE.ConeGeometry(5, 10, 3), silver)
  flag.position.y = 69
  altitude[2].add(flag)
  for (const id of ['asi', 'load', 'vsi', 'alt'] as const) {
    const [x, y] = gauges[id]
    add(cylinder(8, 2), graphite, x, y, 15.4)
    add(cylinder(3, 1), nickel, x, y, 16.8)
  }
  const turn = pivot('turn-coordinator', -197, 347, 10)
  const pointer = hardware(turn)
  pointer.add(new THREE.BoxGeometry(101, 4, 1), silver)
  pointer.add(new THREE.BoxGeometry(4, 14, 1), silver, 0, -6, 0)
  pointer.add(cylinder(6, 3), silver)
  pointer.finish()
  const ball = pivot('slip-ball', -197, 395, 11)
  ball.add(new THREE.Mesh(new THREE.SphereGeometry(7.2, 16, 12), rubber))
  finish()
  function set(s: Reading) {
    speed.rotation.z = -angle(airspeed, s.knots) * rad
    load.rotation.z = -angle(acceleration, s.g) * rad
    high.rotation.z = -angle(acceleration, s.maximum) * rad
    low.rotation.z = -angle(acceleration, s.minimum) * rad
    vsi.rotation.z = -angle(vertical, s.vsi) * rad
    const values = altimeter(s.feet)
    altitude.forEach((pivot, i) => (pivot.rotation.z = -values[i] * rad))
    card.rotation.z = s.heading * rad
    gyro.rotation.set(s.pitch * rad, 0, s.bank * rad, 'ZXY')
    turn.rotation.z = -s.turn * (20 / 3) * rad
    ball.visible = s.ballValid
    ball.position.x = -197 + s.ball * 28
    stick.rotation.set(s.stickAft * rad, 0, -s.stickRight * rad, 'ZXY')
    glassKey.rotation.z = 0.05
  }
  return { root, set }
}
