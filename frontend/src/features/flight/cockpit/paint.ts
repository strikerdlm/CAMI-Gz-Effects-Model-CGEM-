import { acceleration, airspeed, angle, rad, vertical, wrap, type Reading } from './motion'
import { bolts, breakers, gauges, ids, switches, toggleX, type Gauge } from './panel'

type C = CanvasRenderingContext2D
const white = '#f6f6ed',
  ink = '#10131b',
  amber = '#ffcf3c',
  red = '#ff453c',
  green = '#56dd88'
export const textureBounds = { width: 1536, height: 1024, left: -768, top: -16 }

function text(c: C, s: string, x: number, y: number, size: number, fill = white, weight = 600) {
  c.fillStyle = fill
  c.font = weight + ' ' + size + 'px Arial, sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(s, x, y)
}
function line(c: C, x: number, y: number, u: number, v: number, w = 2, color = white) {
  c.strokeStyle = color
  c.lineWidth = w
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(u, v)
  c.stroke()
}
function circle(c: C, r: number, fill: string | CanvasGradient) {
  c.fillStyle = fill
  c.beginPath()
  c.arc(0, 0, r, 0, Math.PI * 2)
  c.fill()
}
function arc(c: C, r: number, start: number, end: number, color: string, w = 3) {
  c.beginPath()
  c.arc(0, 0, r, (start - 90) * rad, (end - 90) * rad)
  c.strokeStyle = color
  c.lineWidth = w
  c.stroke()
}
function tick(c: C, a: number, r: number, len: number, w = 1.5, color = white) {
  const x = Math.sin(rad * a),
    y = -Math.cos(rad * a)
  line(c, x * r, y * r, x * (r - len), y * (r - len), w, color)
}
function label(c: C, a: number, r: number, s: string, size = 13, rotate = false) {
  if (rotate) {
    c.save()
    c.rotate(rad * a)
    text(c, s, 0, -r, size)
    c.restore()
  } else text(c, s, Math.sin(a * rad) * r, -Math.cos(a * rad) * r, size)
}
function sign(c: C, s: string, x: number, y: number, w: number, h = 13, size = 9, fill = ink) {
  c.fillStyle = '#afb4bc'
  c.fillRect(x - w / 2 - 0.7, y - h / 2 - 0.7, w + 1.4, h + 1.4)
  c.fillStyle = fill
  c.fillRect(x - w / 2, y - h / 2, w, h)
  text(c, s, x, y + 0.25, size)
}
function face(c: C, r: number) {
  const g = c.createRadialGradient(-19, 27, 3, 0, 0, r)
  g.addColorStop(0, '#282a30')
  g.addColorStop(0.75, '#151821')
  g.addColorStop(1, '#04060b')
  circle(c, r, g)
}
function rose(c: C) {
  for (let d = 0; d < 360; d += 5) {
    tick(c, d, 77, d % 30 === 0 ? 12 : d % 10 === 0 ? 8 : 5, d % 10 === 0 ? 2 : 1.1)
    if (d % 30 === 0) label(c, d, 54, d % 90 === 0 ? 'NESW'[d / 90] : String(d / 10), 15, true)
  }
}
function airspeedFace(c: C) {
  arc(c, 76, angle(airspeed, 60), angle(airspeed, 158), green, 4)
  arc(c, 76, angle(airspeed, 158), angle(airspeed, 220), amber, 4)
  for (let v = 40; v <= 260; v += 5) {
    const d = angle(airspeed, v)
    tick(c, d, 74, v % 20 === 0 ? 14 : v % 10 === 0 ? 10 : 6, v % 20 === 0 ? 2.5 : 1.4)
    if (v % 20 === 0 && v !== 240) label(c, d, 50, String(v), v >= 180 ? 12 : 13.3)
  }
  tick(c, angle(airspeed, 220), 79, 24, 4, red)
  text(c, 'AIRSPEED', 0, -15, 9.5)
  text(c, 'KNOTS', 0, 20, 9)
}
function accelFace(c: C) {
  arc(c, 76, -108, 180, green, 4)
  arc(c, 76, 180, 216, amber, 4)
  for (let v = -6; v <= 12; v += 0.2) {
    const n = Math.round(v * 5),
      a = angle(acceleration, n / 5)
    tick(c, a, 73, n % 10 === 0 ? 13 : n % 5 === 0 ? 8 : 4, n % 10 === 0 ? 2 : 1)
    if (n % 10 === 0) label(c, a, 49, String(n / 5), 16)
  }
  for (const x of [-6, 10]) tick(c, angle(acceleration, x), 78, 14, 3.5, red)
  text(c, 'ACCELERATION', 0, -19, 8)
  text(c, 'G UNITS', 0, -8, 10)
}
function altFace(c: C) {
  for (let i = 0; i < 50; i++) {
    tick(c, i * 7.2, 78, i % 5 === 0 ? 13 : 7, i % 5 === 0 ? 2 : 1.25)
    if (i % 5 === 0) label(c, i * 7.2, 53, String(i / 5), 17)
  }
  text(c, 'FEET', 0, -34, 8)
  text(c, 'ALT', 0, -19, 13)
  text(c, '100 FT', -28, 5, 7)
  text(c, 'inHg', 34, -14, 7)
  for (let i = 0; i < 4; i++) line(c, -19 + 9 * i, 24, -8 + 9 * i, 39, 4)
}
function vsiFace(c: C) {
  for (let i = -40; i <= 40; i++) {
    const a = angle(vertical, i * 100)
    tick(c, a, 76, i % 10 === 0 ? 16 : i % 5 === 0 ? 11 : 6, i % 5 === 0 ? 2.1 : 1)
    if (i % 10 === 0 && Math.abs(i) < 40) label(c, a, 50, String(Math.abs(i) / 10), 16)
  }
  text(c, '4', 49, 0, 16)
  text(c, 'UP', -51, -21, 8)
  text(c, 'DOWN', -36, 19, 8)
  text(c, 'VERTICAL SPEED', 0, -22, 8)
  text(c, '1000 FT / MIN', 0, -11, 8)
}
function minorFace(c: C, id: Gauge, r: number) {
  if (id === 'usb') {
    text(c, 'MODE', -32, 15, 7)
    for (const y of [8, 28]) {
      c.fillStyle = '#d1bb96'
      c.fillRect(-14, y - 8, 35, 17)
      c.fillStyle = '#05080d'
      c.fillRect(-11, y - 5, 29, 12)
      line(c, -10, y - 3, 17, y - 3, 2.5, '#909db1')
    }
    text(c, 'USB  5V', 3, 44, 6)
  } else if (id === 'vor') {
    c.save()
    c.rotate(Math.PI)
    rose(c)
    c.restore()
    for (const d of [-40, -32, -24, -16, -8, 8, 16, 24, 32, 40]) {
      line(c, d, -3, d, 3, 1.4)
      line(c, -3, d, 3, d, 1.4)
    }
    arc(c, 6, 0, 360, white, 1.1)
    tick(c, 0, 61, 10, 4, amber)
    sign(c, 'NAV', 33, -21, 22, 11, 8, '#ad221e')
    sign(c, 'GS', 17, 38, 17, 10, 7, '#ad221e')
  } else if (id === 'turn') {
    text(c, 'NO PITCH INFORMATION', 0, -31, 7)
    text(c, 'TURN COORDINATOR', 0, 22, 8)
    text(c, '2 MIN', 0, 33, 9)
    text(c, 'L', -54, 32, 12)
    text(c, 'R', 54, 32, 12)
    for (const d of [70, 90, 110, 250, 270, 290]) tick(c, d, 73, 12, 3)
    for (const [i, s] of ['ALT', 'ST', 'TRK', 'HI'].entries()) text(c, s, (i - 1.5) * 23, -18, 7)
    line(c, -37, 48, 37, 48, 15, '#85939d')
    line(c, -37, 46, 37, 46, 8, '#b5bcc0')
    for (const x of [-10, 10]) line(c, x, 40, x, 56, 2, ink)
  } else if (id === 'heading') {
    rose(c)
  } else if (id === 'fuel') {
    arc(c, 73, -45, 52, green)
    arc(c, 73, 52, 70, amber)
    for (let i = 0; i <= 30; i++) {
      const a = -80 + (i * 160) / 30
      tick(c, a, 71, i % 5 === 0 ? 11 : 6)
      tick(c, 180 + a, 71, i % 5 === 0 ? 11 : 6)
      if (i % 5 === 0) {
        label(c, a, 53, String(i + 10), 10)
        label(c, 180 + a, 53, String(30 - i), 10)
      }
    }
    line(c, -75, 0, 75, 0, 1.6)
    arc(c, 73, 121, 254, green)
    text(c, 'MANIFOLD', 0, -28, 10)
    text(c, 'PRESSURE   IN HG', 0, -17, 7)
    text(c, 'FUEL FLOW', 0, 19, 9)
    text(c, 'GAL/HR', 0, 30, 7)
    sign(c, 'INOP', 0, 0, 35, 13, 8, '#8a3829')
  } else if (id === 'tach') {
    sign(c, 'DIGITAL TACHOMETER', 0, -36, 97, 13, 8, '#343b3e')
    text(c, 'Tachometer                  RPM', 0, 19, 8)
    for (let i = 0; i < 3; i++) text(c, ['HOURS', 'CLEAR', 'TACH'][i], (i - 1) * 28, 31, 6)
  } else if (id === 'oil') {
    text(c, 'OIL        OIL', 0, -52, 10)
    for (let i = 0; i < 17; i++) {
      const y = i * 5 - 39
      for (const s of [-1, 1])
        line(c, s * 6, y, s * 14, y, 4, i < 2 || i > 14 ? red : i < 5 || i > 12 ? amber : green)
      if (i % 4 === 0) {
        text(c, String(100 - i * 5), -28, y, 8)
        text(c, String(260 - i * 10), 28, y, 8)
      }
    }
    text(c, 'PSI              °F', 0, 48, 10)
  } else if (id === 'monitor') {
    text(c, 'EDM   700', 0, 23, 6)
    line(c, -24, -4, 24, -4, 17, '#080c14')
  } else if (id === 'amps' || id.endsWith('Tank')) {
    const amp = id === 'amps'
    for (let i = 0; i <= 10; i++) tick(c, -66 + 13.2 * i, r - 9, i % 5 === 0 ? 8 : 5, 1.5)
    text(c, amp ? '−60    0    +60' : '0      ½      1', 0, -r * 0.39, amp ? 6.8 : 9)
    text(c, amp ? 'AMPS' : 'FUEL', 0, 12, 8)
  }
}
export function plate(c: C) {
  const { width: w, height: h, left, top } = textureBounds
  const g = c.createLinearGradient(-380, -25, 290, 910)
  g.addColorStop(0, '#888e99')
  g.addColorStop(0.52, '#677180')
  g.addColorStop(0.96, '#4b5361')
  c.fillStyle = g
  c.fillRect(left, top, w, h)
  // Deterministic finely stippled aluminium paint.
  let seed = 2789
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < 205000; i++) {
    c.fillStyle = i % 2 ? '#151e3026' : '#eff5ff22'
    c.fillRect(left + random() * w, top + random() * h, 0.92, 0.92)
  }
  // Glare shield lip and the shallow step down to the equipment shelf.
  const lip = c.createLinearGradient(0, 0, 0, 44)
  lip.addColorStop(0, '#f9f2db77')
  lip.addColorStop(0.14, '#101a30aa')
  lip.addColorStop(1, '#101a3000')
  c.fillStyle = lip
  c.fillRect(left, 0, w, 44)
  const shadow = c.createLinearGradient(0, 474, 0, 518)
  shadow.addColorStop(0, '#081124a6')
  shadow.addColorStop(1, '#08112400')
  c.fillStyle = shadow
  c.fillRect(left, 474, w, 44)
  for (const id of ids) {
    const [x, y, r] = gauges[id]
    c.save()
    c.translate(x, y)
    const shade = c.createRadialGradient(0, 3, r - 5, 0, 4, r + 10)
    shade.addColorStop(0, '#050b1bc2')
    shade.addColorStop(1, '#00000000')
    circle(c, r + 10, shade)
    face(c, r)
    if (id === 'asi') airspeedFace(c)
    else if (id === 'alt') altFace(c)
    else if (id === 'load') accelFace(c)
    else if (id === 'vsi') vsiFace(c)
    else minorFace(c, id, r)
    c.restore()
  }
  for (const [x, y] of bolts) {
    c.save()
    c.translate(x + 1, y + 3)
    circle(c, 11, '#13131a70')
    c.restore()
  }
  sign(c, 'EXTRA 300 L', 212, 25, 90, 16, 11)
  sign(c, 'N251EC', 352, 129, 59, 16, 11)
  sign(c, 'Vₐ 158 KTS  (ACRO)', -215, 17, 103, 14, 9)
  sign(c, 'Vₐ 140 KTS  (NORMAL)', -215, 29, 103, 11, 8)
  sign(c, 'MAGNETIC CORRECTION', 523, 240, 98, 11, 7)
  c.fillStyle = '#d9cfb6'
  c.fillRect(476, 247, 95, 30)
  for (let i = 0; i <= 6; i++) line(c, 476 + i * 15.8, 247, 476 + i * 15.8, 277, 0.7, ink)
  for (let j = 0; j < 3; j++) line(c, 476, 247 + j * 10, 571, 247 + j * 10, 0.6, ink)
  for (let i = 0; i < 6; i++) text(c, String(i * 60), 484 + i * 15.8, 252, 6, ink)
  sign(c, 'GPS 1', -526, 262, 40, 11, 8)
  sign(c, 'GPS 2', -526, 303, 40, 11, 8)
  sign(c, 'A/P', -558, 280, 25, 12, 8)
  sign(c, 'CAGE', 99, 254, 33, 11, 8)
  for (const [i, s] of switches.entries()) {
    const x = toggleX(i)
    c.save()
    c.translate(x + 2, 465)
    circle(c, 13, '#09152777')
    c.restore()
    sign(c, i < 7 ? 'ON' : i < 9 ? 'FWD' : 'ON', x, 443, 50, 10, 8)
    sign(c, s, x, 494, 50, 28, 7.4)
    sign(c, i === 2 ? 'STARTER' : i === 7 || i === 8 ? 'BACK' : 'OFF', x, 514, 50, 11, 7)
  }
  for (const [i, x] of breakers.entries())
    sign(c, ['COM 1', 'NAV', 'CONV', 'T/C', 'AI', 'DG', 'XPDR', 'EDM'][i], x, 484, 33, 12, 8)
  for (const [x, s] of [
    [-443, 'NO SMOKING'],
    [-261, 'CENTER TANK'],
    [-135, 'WING TANKS'],
    [53, 'AEROBATIC FLIGHT'],
    [337, 'START'],
  ] as const)
    sign(c, s, x, 565, 110, 15, 10)
  sign(c, 'OBSERVE LIMITATIONS', -417, 543, 139, 18, 9)
  sign(c, 'SEE FLIGHT MANUAL', 41, 582, 131, 13, 8)
  sign(c, 'PASSENGER BRIEFING REQUIRED', 0, 973, 239, 18, 10)
  radios(c)
  for (const x of [-194, 191]) {
    sign(c, x < 0 ? 'COM 1' : 'ELT', x, 730, 49, 13, 9)
    sign(c, x < 0 ? 'COM 2' : 'ARM', x, 780, 49, 13, 9)
  }
}

function radios(c: C) {
  for (const [y, h] of [
    [697, 112],
    [814, 67],
    [886, 72],
  ]) {
    c.fillStyle = '#111722'
    c.fillRect(-153, y, 306, h)
    c.fillStyle = '#2a3343'
    c.fillRect(-149, y + 2, 298, h - 6)
    const g = c.createLinearGradient(-78, y, 78, y + h)
    g.addColorStop(0, '#050b16')
    g.addColorStop(0.45, y === 697 ? '#141e43' : '#161926')
    g.addColorStop(1, '#070914')
    c.fillStyle = g
    c.fillRect(-96, y + 9, 182, h - 35)
    const keys =
      y === 697
        ? ['CDI', 'OBS', 'MSG', 'FPL', 'VNAV', 'PROC']
        : y === 814
          ? ['COM', 'VOL', 'NAV', 'MON', 'MEM', 'ENT']
          : ['0', '1', '2', '3', '4', '5', '6', '7', 'VFR', 'ENT']
    keys.forEach((k, i) =>
      sign(c, k, -97 + ((i + 0.5) * 193) / keys.length, y + h - 13, 187 / keys.length, 13, 7),
    )
    if (y === 697) {
      for (const [i, s] of ['RNG', 'MENU', 'CLR', 'ENT'].entries())
        sign(c, s, 116, 711 + 15 * i, 36, 12, 7)
      text(c, 'GNS 430W', -123, 709, 7)
    }
    if (y === 886) text(c, 'GTX 345', -123, 896, 7)
  }
}

// The blue/brown gyro sphere carries a latitude grid. Pole to pole is 180°.
export function horizon(c: C) {
  const fill = c.createLinearGradient(0, 0, 0, 512)
  fill.addColorStop(0, '#105281')
  fill.addColorStop(0.49, '#47b6e8')
  fill.addColorStop(0.5, '#82cdea')
  fill.addColorStop(0.501, '#9c6650')
  fill.addColorStop(0.7, '#633f34')
  fill.addColorStop(1, '#392a25')
  c.fillStyle = fill
  c.fillRect(0, 0, 1024, 512)
  line(c, 0, 256, 1024, 256, 3, white)
  for (const center of [256, 768]) {
    for (let i = -8; i <= 8; i++) {
      if (!i) continue
      const y = 256 + (i * 256) / 18,
        w = i % 2 === 0 ? 27 : 11
      line(c, center - w, y, center + w, y, 2.2, white)
      if (i % 2 === 0)
        for (const side of [-1, 1]) text(c, String(Math.abs(i * 5)), center + side * 40, y, 10)
    }
  }
}

function miniature(c: C) {
  c.strokeStyle = white
  c.lineWidth = 2
  c.beginPath()
  c.moveTo(0, -44)
  for (const [x, y] of [
    [4, -34],
    [5, -14],
    [36, 5],
    [36, 12],
    [5, 5],
    [3, 27],
    [14, 33],
    [14, 38],
    [0, 36],
    [-14, 38],
    [-14, 33],
    [-3, 27],
    [-5, 5],
    [-36, 12],
    [-36, 5],
    [-5, -14],
    [-4, -34],
    [0, -44],
  ])
    c.lineTo(x, y)
  c.stroke()
  text(c, 'N251EC', 0, 0, 7)
  tick(c, 0, 77, 15, 3, white)
}

/** Small dynamic instrument windows. All coordinates here are local to a face. */
export function windowArt(c: C, id: Gauge, s: Reading) {
  if (id === 'tach') {
    c.fillStyle = '#a5b890'
    c.fillRect(-51, -22, 102, 32)
    text(c, String(s.rpm), 0, -5, 26, '#1a2d24', 700)
  } else if (id === 'alt') {
    sign(c, (s.hpa / 33.8638866667).toFixed(2), 53, 0, 36, 16, 11)
  } else if (id === 'heading') {
    miniature(c)
    if (!s.headingValid) sign(c, 'HDG', 26, -23, 31, 14, 10, '#b73220')
  } else if (id === 'compass') {
    c.fillStyle = '#060b12'
    c.fillRect(-43, -18, 86, 38)
    c.save()
    c.beginPath()
    c.rect(-42, -18, 84, 37)
    c.clip()
    // The near side of a compass drum reads in reverse order.
    for (let v = 0; v < 360; v += 5) {
      const x = (wrap(s.heading - v + 180) - 180) * 0.97
      if (Math.abs(x) > 54) continue
      line(c, x, 9, x, v % 30 ? 4 : 0, v % 30 ? 1 : 1.75)
      if (v % 30 === 0) text(c, v % 90 === 0 ? 'NESW'[v / 90] : String(v / 10), x, -8, 13)
    }
    c.restore()
    line(c, 0, -18, 0, 17, 1.3, amber)
    if (!s.headingValid) sign(c, 'HDG', 0, 0, 40, 18, 10, '#b73220')
  } else if (id === 'attitude') {
    arc(c, 69, -92, 92, '#255277bd', 17)
    for (const v of [-90, -60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60, 90])
      tick(c, v, 76, v % 30 ? 7 : 13, 2)
    c.save()
    c.rotate(-s.bank * rad)
    c.fillStyle = amber
    c.beginPath()
    c.moveTo(0, -64)
    c.lineTo(-6, -50)
    c.lineTo(6, -50)
    c.closePath()
    c.fill()
    c.restore()
    c.shadowColor = '#000a'
    c.shadowBlur = 4
    c.shadowOffsetY = 2
    for (const side of [-1, 1]) {
      line(c, side * 49, 0, side * 13, 0, 5, '#ffdd14')
      line(c, side * 13, 0, side * 8, 7, 4, '#ffdd14')
    }
    circle(c, 3, '#ffdd14')
  }
}

export function lens(c: C) {
  const g = c.createLinearGradient(-80, -90, 52, 95)
  g.addColorStop(0, '#c4eaff4e')
  g.addColorStop(0.42, '#b7d3fc13')
  g.addColorStop(0.43, '#a1d7ff04')
  g.addColorStop(0.85, '#c5e4ff0d')
  g.addColorStop(1, '#f5f7ea33')
  circle(c, 100, g)
  // Diffuse canopy reflection stays faint enough to see all hands.
  c.save()
  c.beginPath()
  c.arc(0, 0, 99, 0, Math.PI * 2)
  c.clip()
  c.rotate(-0.16)
  c.fillStyle = '#ecf6ff09'
  for (const x of [-75, -59, -43, -27]) c.fillRect(x, -86, 12, 138)
  c.restore()
  arc(c, 97, -63, 5, '#f4faff4a', 1.4)
  arc(c, 95, 105, 145, '#b7d1ef29', 2.2)
}
