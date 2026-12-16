import * as THREE from 'three'
import { buildPanel, windows } from './model'
import { scale } from './panel'
import { horizon, lens, plate, textureBounds, windowArt } from './paint'
import { prepareInstruments, type Airframe } from './motion'

function canvas(width: number, height: number) {
  const node = document.createElement('canvas')
  node.width = width
  node.height = height
  const c = node.getContext('2d')
  if (!c) throw new Error('Panel artwork requires a 2D context')
  const texture = new THREE.CanvasTexture(node)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return { c, texture }
}

/** One instrument pass on the aircraft viewport. The existing outside scene,
 * vision mask and side EFIS retain their own rendering and shared time base. */
export function createCockpit(frames: readonly Airframe[]) {
  const read = prepareInstruments(frames)
  const { width, height, left, top } = textureBounds
  const panel = canvas(width * 2, height * 2),
    glass = canvas(256, 256)
  const ball = canvas(1024, 512),
    live = canvas(windows.length * 400, 400)
  live.texture.generateMipmaps = false
  live.texture.minFilter = THREE.LinearFilter
  panel.c.scale(2, 2)
  panel.c.translate(-left, -top)
  plate(panel.c)
  glass.c.translate(128, 128)
  glass.c.scale(1.28, 1.28)
  lens(glass.c)
  horizon(ball.c)
  const { root, set } = buildPanel({
    panel: panel.texture,
    glass: glass.texture,
    horizon: ball.texture,
    windows: live.texture,
  })
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(43, 1, 0.04, 4)
  const inverse = new THREE.Quaternion()
  const key = new THREE.DirectionalLight(0xffefd4, 2.8)
  key.position.set(-4, 7, 3)
  const rim = new THREE.DirectionalLight(0xc3e2ff, 1.1)
  rim.position.set(4, 3, 6)
  scene.add(root, key, rim, new THREE.HemisphereLight(0xe2eeff, 0x8d95a4, 2.1))
  let last = ''
  function render(
    renderer: THREE.WebGLRenderer,
    frame: Airframe,
    feet: number,
    hpa: number,
    width: number,
    height: number,
    sunlight: THREE.Vector3,
    aircraft: THREE.Quaternion,
    view: 'pilot' | 'all' | 'six' = 'pilot',
  ) {
    const s = read(frame, feet, hpa)
    set(s)
    // Rotate the exterior sun into the panel camera's right, up, aft axes.
    const sun = key.position.copy(sunlight).applyQuaternion(inverse.copy(aircraft).invert())
    key.position.set(sun.y, -sun.z, -sun.x)
    const detail = view === 'six'
    const visibleHeight = detail
      ? Math.max(540, (690 * height) / width)
      : Math.max(view === 'all' ? 1220 : 935, (1480 * height) / width)
    const focusY = detail ? 246 : view === 'all' ? 444 : Math.min(455, visibleHeight * 0.3)
    const distance = 1940
    camera.position.set(0, -focusY * scale, distance * scale)
    camera.aspect = width / height
    camera.fov = (2 * Math.atan(visibleHeight / (2 * distance)) * 180) / Math.PI
    camera.updateProjectionMatrix()
    const stamp = [s.bank, s.heading, s.headingValid, s.rpm, s.hpa].join('/')
    if (stamp !== last) {
      const c = live.c
      c.clearRect(0, 0, c.canvas.width, c.canvas.height)
      windows.forEach((id, i) => {
        c.save()
        c.translate(200 + i * 400, 200)
        c.scale(2, 2)
        windowArt(c, id, s)
        c.restore()
      })
      live.texture.needsUpdate = true
      last = stamp
    }
    renderer.clearDepth()
    renderer.render(scene, camera)
  }
  function dispose() {
    const materials = new Set<THREE.Material>()
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose()
        for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) materials.add(m)
      }
    })
    materials.forEach((m) => m.dispose())
    for (const { texture, c } of [panel, glass, ball, live]) {
      texture.dispose()
      c.canvas.width = 0
      c.canvas.height = 0
    }
    scene.clear()
  }
  return { render, dispose, root }
}
