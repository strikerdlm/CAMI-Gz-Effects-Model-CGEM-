import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { createLandscape, terrainGeometry, sunlight } from "./landscape";
import { prepareMotion } from "./sceneMotion";
import {
  createAircraft,
  EXTRA300_COCKPIT,
  fitPropellerSweep,
} from "./aircraft";
import { bodyToWorld, forceVectors, nedToWorld } from "./sceneMath";
import { sampleFlight } from "./timeline";
import { drawPfd } from "./instruments";
import { drawVisionCue } from "./vision";
import type {
  FlightFrame,
  FlightSimulationResponse,
  SceneOptions,
} from "./types";

const FORCE_COLORS = {
  lift: 0x50edda,
  drag: 0xffab66,
  thrust: 0xb7ed76,
  weight: 0xed86dd,
};

/** Synchronous frame rendering after ready, shared by playback, seeking and video. */
export class FlightScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.04, 100000);
  private aircraft: ReturnType<typeof createAircraft>;
  readonly ready: Promise<void>;
  private simulation: FlightSimulationResponse | null = null;
  private origin = new THREE.Vector3();
  private width = 1100;
  private height = 420;
  private terrain: THREE.Mesh;
  private sky: THREE.Mesh;
  private sun = new THREE.DirectionalLight(0xffefda, 3.3);
  private motion = prepareMotion([], this.origin);
  private trail = new Line2(
    this.motion.path,
    new LineMaterial({
      color: 0xabffef,
      linewidth: 2,
      alphaToCoverage: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  private clearRadius = 4200;
  private arrows = {} as Record<keyof typeof FORCE_COLORS, THREE.ArrowHelper>;
  private panelCanvas = document.createElement("canvas");
  private panelTexture: THREE.CanvasTexture;
  private cockpitPanel = new THREE.Group();
  private panelContext: CanvasRenderingContext2D;
  private hudCanvas = document.createElement("canvas");
  private hudTexture: THREE.CanvasTexture;
  private hudContext: CanvasRenderingContext2D;
  private hudScene = new THREE.Scene();
  private hudCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private lastTime = 0;
  private lastOptions: SceneOptions | null = null;
  private orbitYaw = 0.8;
  private orbitPitch = 0.32;
  private orbitRadius = 16;
  private dragging: { x: number; y: number; id: number } | null = null;
  private disposed = false;
  private contextLost = false;
  private textures: THREE.Texture[] = [];
  private onError?: (message: string) => void;

  private canvas: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement, onError?: (message: string) => void) {
    this.canvas = canvas;
    this.onError = onError;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    this.aircraft = createAircraft();
    this.ready = this.aircraft.ready.then(() => {
      if (this.disposed) return;
      fitPropellerSweep(this.aircraft.root);
      if (this.lastOptions) this.render(this.lastTime, this.lastOptions);
    });
    void this.ready.catch(() => undefined);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;

    this.scene.add(new THREE.HemisphereLight(0xc4e5ff, 0xb8bca6, 2.1));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, {
      left: -9,
      right: 9,
      top: 9,
      bottom: -9,
      near: 1,
      far: 120,
    });
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.06;
    this.scene.add(this.sun, this.sun.target, this.aircraft.root, this.trail);
    const landscape = createLandscape(this.clearRadius);
    this.sky = landscape.sky;
    this.terrain = landscape.terrain;
    this.textures.push(...landscape.textures);
    // Educational path under the airframe, including through turns where
    // the previous position projects in front of the tail or canopy.
    this.terrain.renderOrder = -2;
    this.trail.renderOrder = -1;
    this.scene.add(this.sky, this.terrain);
    for (const key of Object.keys(
      FORCE_COLORS,
    ) as (keyof typeof FORCE_COLORS)[]) {
      const arrow = new THREE.ArrowHelper(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(),
        4,
        FORCE_COLORS[key],
        0.35,
        0.18,
      );
      arrow.traverse((o) => {
        o.renderOrder = 50;
        if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          ms.forEach((m) => {
            m.depthTest = false;
            m.depthWrite = false;
          });
        }
      });
      this.arrows[key] = arrow;
      this.scene.add(arrow);
    }
    this.panelCanvas.width = 600;
    this.panelCanvas.height = 760;
    this.panelContext = this.panelCanvas.getContext("2d")!;
    this.panelTexture = new THREE.CanvasTexture(this.panelCanvas);
    this.panelTexture.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(this.panelTexture);
    // Panel local basis: screen right = body right, screen up = body up.
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.22, 0.28),
      new THREE.MeshBasicMaterial({
        map: this.panelTexture,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    panel.name = "live-TXi-panel";
    panel.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().set(0, 0, -1, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 1),
    );
    panel.position.fromArray(EXTRA300_COCKPIT.panel);
    this.cockpitPanel.add(panel);
    // Shroud and recessed bezel in body coordinates. They stay fixed relative
    // to the pilot's eye, even at inverted and vertical attitudes.
    const backing = new THREE.Mesh(
      new RoundedBoxGeometry(0.055, 0.515, 0.33, 3, 0.025),
      new THREE.MeshStandardMaterial({ color: 0x303944, roughness: 0.65 }),
    );
    backing.position.copy(panel.position).add(new THREE.Vector3(0.04, 0, 0));
    const trim = new THREE.MeshStandardMaterial({
      color: 0x181f25,
      roughness: 0.65,
    });
    const bezel = new THREE.Mesh(
      new RoundedBoxGeometry(0.027, 0.254, 0.31, 3, 0.01),
      trim,
    );
    bezel.position.copy(panel.position).add(new THREE.Vector3(0.015, 0, 0));
    const shroud = new THREE.Mesh(
      new RoundedBoxGeometry(0.1, 0.52, 0.031, 3, 0.014),
      trim,
    );
    shroud.position
      .copy(panel.position)
      .add(new THREE.Vector3(0.018, 0, -0.164));
    this.cockpitPanel.add(backing, bezel, shroud);
    const cap = new THREE.CylinderGeometry(0.005, 0.005, 0.004, 10).rotateZ(
      Math.PI / 2,
    );
    const steel = new THREE.MeshStandardMaterial({
      color: 0xa2afb8,
      metalness: 0.45,
      roughness: 0.5,
    });
    for (const y of [-0.2, -0.143, 0.143, 0.2]) {
      for (const z of [-0.12, 0.12]) {
        const bolt = new THREE.Mesh(cap, steel);
        bolt.position.copy(panel.position).add(new THREE.Vector3(0.012, y, z));
        this.cockpitPanel.add(bolt);
      }
    }
    this.aircraft.root.add(this.cockpitPanel);

    this.hudContext = this.hudCanvas.getContext("2d")!;
    this.hudTexture = new THREE.CanvasTexture(this.hudCanvas);
    this.hudTexture.colorSpace = THREE.SRGBColorSpace;
    this.hudTexture.generateMipmaps = false;
    this.hudTexture.minFilter = THREE.LinearFilter;
    this.textures.push(this.hudTexture);
    const overlay = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.MeshBasicMaterial({
        map: this.hudTexture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.hudScene.add(overlay);
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", this.pointerDown);
    canvas.addEventListener("pointermove", this.pointerMove);
    canvas.addEventListener("pointerup", this.pointerUp);
    canvas.addEventListener("pointercancel", this.pointerUp);
    canvas.addEventListener("wheel", this.wheel, { passive: false });
    canvas.addEventListener("webglcontextlost", this.lost);
    canvas.addEventListener("webglcontextrestored", this.restored);
    this.resize(canvas.clientWidth || 1100, canvas.clientHeight || 420);
  }
  setSimulation(sim: FlightSimulationResponse) {
    this.simulation = sim;
    const first = sim.frames[0];
    this.origin.copy(
      first ? nedToWorld(first.position_m) : new THREE.Vector3(),
    );
    this.origin.y = 0;
    this.trail.geometry.dispose();
    this.motion = prepareMotion(sim.frames, this.origin);
    this.trail.geometry = this.motion.path;
    const clearRadius = Math.max(4200, this.motion.radius);
    if (clearRadius !== this.clearRadius) {
      this.terrain.geometry.dispose();
      this.terrain.geometry = terrainGeometry(clearRadius);
      this.clearRadius = clearRadius;
    }
    this.orbitYaw = 0.8;
    this.orbitPitch = 0.32;
    this.orbitRadius = 16;
  }
  resize(
    width: number,
    height: number,
    pixelRatio = window.devicePixelRatio || 1,
  ) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setPixelRatio(Math.min(2, Math.max(1, pixelRatio)));
    this.renderer.setSize(this.width, this.height, false);
    // Match the drawing buffer so small force labels retain their aspect and
    // sharpness on phones as well as in the fixed-resolution MP4 compositor.
    if (
      this.hudCanvas.width !== this.canvas.width ||
      this.hudCanvas.height !== this.canvas.height
    ) {
      // WebGL allocates immutable storage for this CanvasTexture.
      this.hudTexture.dispose();
      this.hudCanvas.width = this.canvas.width;
      this.hudCanvas.height = this.canvas.height;
      this.hudTexture.needsUpdate = true;
    }
  }
  render(time: number, options: SceneOptions) {
    if (this.disposed || this.contextLost) return;
    this.lastTime = time;
    this.lastOptions = { ...options };
    const frame = this.simulation
      ? sampleFlight(this.simulation.frames, time)
      : null;
    if (!frame) return;
    const aircraft = this.aircraft.root;
    aircraft.position.copy(nedToWorld(frame.position_m).sub(this.origin));
    aircraft.quaternion.copy(bodyToWorld(frame.quaternion));
    const turns = this.motion.seek(frame, aircraft.position);
    this.aircraft.update(frame, turns);
    aircraft.updateMatrixWorld(true);

    this.sun.position.copy(aircraft.position).addScaledVector(sunlight, 65);
    this.sun.target.position.copy(aircraft.position);
    this.sun.target.updateMatrixWorld();
    this.trail.visible =
      options.showTrail && this.trail.geometry.instanceCount > 0;
    const forces = forceVectors(frame);
    for (const key of Object.keys(
      this.arrows,
    ) as (keyof typeof FORCE_COLORS)[]) {
      const a = this.arrows[key],
        f = forces[key],
        magnitude = f.length();
      a.visible = options.showForces && magnitude > 1;
      a.position.copy(aircraft.position);
      if (magnitude > 1) {
        a.setDirection(f.clone().normalize());
        a.setLength(
          THREE.MathUtils.clamp(magnitude / 4000, 0.65, 8),
          0.36,
          0.2,
        );
      }
    }
    if (options.view === "cockpit" || options.view === "split") {
      drawPfd(this.panelContext, 600, 760, frame, { baroHpa: options.baroHpa });
      this.panelTexture.needsUpdate = true;
    }
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, this.width, this.height);
    this.renderer.clear(true, true, true);
    if (options.view === "split") {
      const left = Math.round(this.width * 0.6);
      this.renderer.setScissorTest(true);
      this.drawView(frame, "chase", 0, left);
      this.drawView(frame, "cockpit", left, this.width - left);
      this.renderer.setScissorTest(false);
    } else this.drawView(frame, options.view, 0, this.width);
    const needsOverlay =
      options.view === "split" ||
      (options.view === "cockpit" ? options.showVision : options.showForces);
    if (!needsOverlay) return;
    this.drawHud(frame, options);
    this.renderer.setViewport(0, 0, this.width, this.height);
    this.renderer.clearDepth();
    this.renderer.render(this.hudScene, this.hudCamera);
  }
  private drawView(
    frame: FlightFrame,
    view: "chase" | "orbit" | "cockpit",
    x: number,
    width: number,
  ) {
    const target = this.aircraft.root.position,
      q = this.aircraft.root.quaternion,
      camera = this.camera;
    camera.aspect = width / this.height;
    camera.up.set(0, 1, 0);
    this.cockpitPanel.visible = view === "cockpit";
    if (view === "cockpit") {
      camera.fov = 67;
      camera.position.copy(
        new THREE.Vector3()
          .fromArray(EXTRA300_COCKPIT.eye)
          .applyQuaternion(q)
          .add(target),
      );
      camera.up.set(0, 0, -1).applyQuaternion(q);
      camera.lookAt(
        new THREE.Vector3()
          .fromArray(EXTRA300_COCKPIT.lookAt)
          .applyQuaternion(q)
          .add(target),
      );
      Object.values(this.arrows).forEach((a) => (a.visible = false));
    } else {
      camera.fov = 38;
      // The aerobatic reference azimuth remains fixed through vertical flight.
      // A projected nose heading would flip the camera 180° at a loop apex.
      const followsHeading =
        view === "chase" && this.simulation?.scenario === "coordinated_turn";
      const cameraAttitude = followsHeading
        ? q
        : bodyToWorld(this.simulation!.frames[0].quaternion);
      const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(
        cameraAttitude,
      );
      forward.y = 0;
      if (forward.lengthSq() < 0.0001) forward.set(0, 0, -1);
      forward.normalize();
      const right = new THREE.Vector3().crossVectors(
        forward,
        new THREE.Vector3(0, 1, 0),
      );
      const yaw = view === "orbit" ? this.orbitYaw : 1.03,
        pitch = view === "orbit" ? this.orbitPitch : 0.112;
      // Heading follows the state; roll/pitch remain visible against the world horizon.
      // Widen through bank entry. Hold distance for loops and rolls to avoid
      // pulsing the zoom twice per revolution.
      const up = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      const chaseRadius = followsHeading ? 12.3 + 4.7 * (1 - up.y * up.y) : 16;
      const radius =
        (view === "orbit" ? this.orbitRadius : chaseRadius) *
        Math.max(1, 1.25 / camera.aspect);
      camera.position
        .copy(target)
        .addScaledVector(forward, -Math.cos(yaw) * Math.cos(pitch) * radius)
        .addScaledVector(right, Math.sin(yaw) * Math.cos(pitch) * radius);
      camera.position.y += Math.sin(pitch) * radius;
      camera.lookAt(
        target
          .clone()
          .add(new THREE.Vector3(0, this.width < 600 ? -0.82 : -0.22, 0)),
      );
      for (const key of Object.keys(
        this.arrows,
      ) as (keyof typeof FORCE_COLORS)[])
        this.arrows[key].visible =
          !!this.lastOptions?.showForces && Math.abs(frame.forces_n[key]) > 1;
    }
    this.sky.position.copy(camera.position);
    camera.updateProjectionMatrix();
    this.renderer.setViewport(x, 0, width, this.height);
    this.renderer.setScissor(x, 0, width, this.height);
    this.renderer.render(this.scene, camera);
  }
  private drawHud(frame: FlightFrame, options: SceneOptions) {
    const ctx = this.hudContext,
      w = this.hudCanvas.width,
      h = this.hudCanvas.height;
    ctx.clearRect(0, 0, w, h);
    if (this.simulation)
      drawVisionCue(ctx, w, h, this.simulation, this.lastTime, options);
    if (options.view === "split") {
      ctx.fillStyle = "rgba(210,231,242,.55)";
      ctx.fillRect(w * 0.6 - 1, 0, 2, h);
    }
    // The legend accompanies physical direction arrows and discloses compressed lengths.
    if (options.showForces && options.view !== "cockpit") {
      const keys = Object.keys(FORCE_COLORS) as (keyof typeof FORCE_COLORS)[];
      // Lay text out in viewport pixels. In split mode keep the force
      // readouts on the external view, outside the pilot's visual field.
      ctx.save();
      ctx.scale(w / this.width, h / this.height);
      const available = this.width * (options.view === "split" ? 0.6 : 1);
      const splitColumns = available >= 315 && available < 620;
      const boxWidth = Math.min(249, available - 16);
      const fontSize = Math.min(11, (boxWidth / 2 - 14) / 8.5);
      const top = this.width < 600 ? 49 : 59;
      ctx.fillStyle = "rgba(7,22,34,.84)";
      if (splitColumns) {
        ctx.fillRect(8, top, 125, 58);
        ctx.fillRect(available - 133, top, 125, 40);
      } else ctx.fillRect(8, top, boxWidth, 58);
      ctx.font = `500 ${fontSize}px "IBM Plex Mono", monospace`;
      for (const [i, key] of keys.entries()) {
        const x =
          14 + (i % 2) * (splitColumns ? available - 141 : boxWidth / 2);
        const y = top + 15 + Math.floor(i / 2) * 18;
        ctx.fillStyle = `#${FORCE_COLORS[key].toString(16).padStart(6, "0")}`;
        ctx.fillRect(x, y - 7, 5, 5);
        ctx.fillText(
          `${key.toUpperCase()} ${(frame.forces_n[key] / 1000).toFixed(1)} kN`,
          x + 9,
          y,
        );
      }
      ctx.fillStyle = "#c1d0d9";
      ctx.font = "11px sans-serif";
      ctx.fillText("Arrow lengths capped", 14, top + 51);
      ctx.restore();
    }
    this.hudTexture.needsUpdate = true;
  }
  private pointerDown = (e: PointerEvent) => {
    if (this.lastOptions?.view !== "orbit") return;
    this.dragging = { x: e.clientX, y: e.clientY, id: e.pointerId };
    this.canvas.setPointerCapture(e.pointerId);
  };
  private pointerMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    this.orbitYaw -= (e.clientX - this.dragging.x) * 0.007;
    this.orbitPitch = THREE.MathUtils.clamp(
      this.orbitPitch + (e.clientY - this.dragging.y) * 0.005,
      -1.3,
      1.4,
    );
    this.dragging = { x: e.clientX, y: e.clientY, id: e.pointerId };
    if (this.lastOptions) this.render(this.lastTime, this.lastOptions);
  };
  private pointerUp = (e: PointerEvent) => {
    if (this.dragging && this.canvas.hasPointerCapture(e.pointerId))
      this.canvas.releasePointerCapture(e.pointerId);
    this.dragging = null;
  };
  private wheel = (e: WheelEvent) => {
    if (this.lastOptions?.view !== "orbit") return;
    e.preventDefault();
    this.orbitRadius = THREE.MathUtils.clamp(
      this.orbitRadius * Math.exp(e.deltaY * 0.001),
      9,
      45,
    );
    this.render(this.lastTime, this.lastOptions);
  };
  private lost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.onError?.(
      "The 3D graphics context was lost. Reload the page to restore the scene.",
    );
  };
  private restored = () => {
    this.contextLost = false;
    if (this.lastOptions) this.render(this.lastTime, this.lastOptions);
  };
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener("pointerdown", this.pointerDown);
    this.canvas.removeEventListener("pointermove", this.pointerMove);
    this.canvas.removeEventListener("pointerup", this.pointerUp);
    this.canvas.removeEventListener("pointercancel", this.pointerUp);
    this.canvas.removeEventListener("wheel", this.wheel);
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.canvas.removeEventListener("webglcontextrestored", this.restored);
    this.aircraft.dispose();
    const geometries = new Set<THREE.BufferGeometry>(),
      materials = new Set<THREE.Material>();
    for (const scene of [this.scene, this.hudScene])
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
          geometries.add(o.geometry);
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) =>
            materials.add(m),
          );
        }
      });
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
  }
}
