/**
 * Three.js renderer (Spec 06 v1.2). Reads snapshots; never writes sim state.
 */
import * as THREE from "three";
import { POLES } from "../config/poles";
import { VEHICLES } from "../config/vehicles";
import { createPoleLayer, poleGap, polePose } from "./poles";
import { createTreeLayer } from "./trees";
import { createVehicleLayer } from "./vehicles";
import type { PoleStand } from "../sim/poles";
import type { TreeStand } from "../sim/trees";
import type { TreeSpec } from "../core/trees/tree";
import { HandGround, handTownOf } from "./handGround";
import type { VehicleYard } from "../sim/vehicles";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { flyStep, followDelta, isTyping, keyEvent, lookStep, NO_KEYS, aimAtCore, keepsFollow, turnToward, releaseAll, startPoint, startView, touchCameraStep } from "./cameraFly";
import type { FlyKeys, TouchCameraStep, TurnKeys } from "./cameraFly";
import { CAMERA, QUALITY_TIERS, RENDER, TOUCH } from "../config/render";
import { ContextGuard } from "./contextGuard";
import { createCardName } from "./cardName";
import { createClearWay } from "./clearWay";
import { createPoleView, createTreeView, createVehicleView } from "./bodyView";
import { createPieceView } from "./pieceView";
import { createSmoothScreen } from "./smoothScreen";
import { rowSender, texelSender } from "./uploads";
import { installGpuTally } from "./gpuTally";
import type { QualitySettings } from "./quality";
import type { Building } from "../core/damage/types";
import type { Piece } from "../core/debris/piece";
import { ALOFT, DEBRIS, LIGHT } from "../config/debris";
import type { Vec3 } from "../core/math/vec";
import type { SimSnapshot } from "../sim/types";
import { computeArrowField, createArrowField } from "./arrowField";
import { arrowColor, arrowLength } from "./arrowStyle";
import { createEnvironment } from "./environment";
import { createFunnel } from "./funnel";
import { simpleFrom } from "./farShapes";
import { threadSource } from "./tileSource";
import type { TileSource } from "./tileSource";
import { createTownView } from "./townView";
import type { Joined, TownView } from "./townView";
import type { GeneratedId } from "../sim/towns/townId";
import { createHouseLayer } from "./houses";
import { createBlockLayers } from "./blocks";
import type { BlockBuilding } from "../core/blocks/types";
import { worldToBlock } from "../core/blocks/layout";
import { createDetailLayer } from "./detailLayer";
import type { MemberStyle } from "./detailLayer";
import type { DetailView } from "../sim/detailBackend";
import { createAloftLayer, createDebrisLayer, createSettledLayer } from "./debris";
import { createLightPuffLayer } from "./lightPuffs";
import { createShardLayer } from "./shards";
import { createDisplaySmoother } from "./displaySmoother";
import { createDustLayer } from "./dust";
import { createLeafLayer } from "./leaves";

/** The town is laid out over ±CITY.extent/2 about the origin (src/sim/city.ts). */

export interface Layers {
  arrows: boolean;
  funnel: boolean;
  tracers: boolean;
  debris: boolean;
  /** Ground roughness tint (Spec 17), off by default. */
  roughness?: boolean;
  /** Peak-wind layer over the ground track (Spec 19 v1.3), off by default. */
  peakWind?: boolean;
}

/** One render of the sim's scene to the screen (Spec 06: the storm layer's render hook). */
export type RenderPass = (scene: THREE.Object3D, camera: THREE.Camera) => void;
/** Draws the frame in place of the plain render: it may render the scene into its own targets
 *  through `render` and composite over it (the storm layer, Spec 11). */
export type RenderHook = (ctx: {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  snapshot: SimSnapshot;
  render: RenderPass;
}) => void;

/** A picked point: on the ground, or a power pole or vehicle there (their index; Spec 23). */
export interface PickPoint extends Vec3 {
  pole?: number;
  vehicle?: number;
}

/** A part of the town the frame test can leave out: neither brought up to date nor drawn. */
export type ScenePart = "houses" | "buildings" | "trees" | "street" | "debris" | "dust" | "tiles";

export interface SimRenderer {
  /** Draw each frame through `hook` (null: the plain render). STORM-13. While `covers()`, it draws the funnel and the dust in its own way
   *  and onto a flat picture: the sim's own aren't brought up to date (REND-41), nor its edges smoothed here (REND-42). */
  setRenderHook(hook: RenderHook | null, covers?: () => boolean): void;
  draw(prev: SimSnapshot, curr: SimSnapshot, alpha: number): void;
  resize(width: number, height: number): void;
  setFollow(follow: boolean): void;
  /** Look at a ground point from close by (stops following the tornado). */
  lookAt(x: number, z: number, distance: number): void;
  /** Put the camera at a point looking at another (stops following the tornado). */
  setView(position: Vec3, target: Vec3): void;
  /** Back to the starting view, of the run that begins next (Spec 24, the map: the storm starts elsewhere). */
  startOver(): void;
  /** Touch (Spec 21): a pinch, twist, tilt or height step; a double tap's flight; and the
   *  one-finger pan held off while a multi-finger gesture is on. */
  touchCamera(o: TouchCameraStep): void;
  flyTo(p: Vec3): void;
  setTouchPanLocked(locked: boolean): void;
  /** A quality tier's drawing settings (Spec 21): pixel ratio cap, dust cap. (The storm layer's
   *  own settings are in stormParams.) */
  setQuality(q: QualitySettings): void;
  /** Bytes of textures and render targets on the GPU now (MOB-17). */
  gpuBytes(): number;
  /** The GPU's name where the browser tells it, and the drawing buffer's size (Diagnostics). */
  gpuName(): string | null;
  bufferSize(): { w: number; h: number };
  /** Called once after a lost WebGL context is restored, before the next draw (MOB-13). */
  onContextRestored(cb: () => void): void;
  setLayers(l: Layers): void;
  /** Center the wind-arrow grid on a fixed point (the lab's block), or on the tornado (null). */
  setArrowCenter(c: { x: number; z: number } | null): void;
  pick(ndcX: number, ndcY: number): PickPoint | null;
  /** The detailed-house member under the cursor, and where on it (Spec 13 member inspector). */
  pickMember(ndcX: number, ndcY: number): { house: number; member: number; point: Vec3 } | null;
  /** Per-member view style for detailed houses (cutaway, utilization colors), re-applied a few
   *  times a second while set. */
  setMemberStyle(style: MemberStyle | null): void;
  setProbes(hover: Vec3 | null, pins: { point: Vec3; color: number }[]): void;
  setDamageColors(on: boolean): void;
  /** The generated town to draw, tile by tile, out to the horizon (REND-50), or none (null). */
  setTown(town: GeneratedId | null): void;
  /** Whether a town planned by hand stands there, with its yards and the fields round it (Spec 24, Slice D2; else the ground is as in the labs). */
  setHandTown(on: boolean): void;
  setDebrisScale(scale: number): void;
  /** Scene exposure multiplier (1 = default). */
  setBrightness(exposure: number): void;
  /** The inflow's dew-point depression (°C) the funnel condenses from (Spec 06 v1.24, REND-23). */
  setInflow(dpd: number): void;
  /** Called when the user moves the camera away from following (pan or fly). */
  onCameraMoved(cb: () => void): void;
  /** Where the camera is and the point it looks at (read-only). */
  cameraPose(): { position: Vec3; target: Vec3 };
  /** For the frame test only (Spec 18, BENCH-11). */
  readonly testing: {
    /** A drawing buffer of this size whatever the window's (null: the window's again). */
    setBuffer(size: { w: number; h: number } | null): void;
    /** Draw calls and triangles since the last call, over all passes. */
    takeDrawStats(): { calls: number; triangles: number };
    /** Every house and tree in full, also from afar (REND-45): to compare the two. */
    fullShapes(on: boolean): void;
    /** A generated town's tiles: held, in full, still to come, drawn; and their buffers (bytes). */
    tileStats(): ReturnType<TownView["stats"]> | null;
    /** Bytes of the numbers the page keeps of what is drawn (each is on the graphics card too), by layer. */
    buffers(): Record<string, number>;
    /** Wait until the graphics card has drawn everything it was given. */
    finish(): void;
    skip(part: ScenePart, off: boolean): void;
  };
  dispose(): void;
}

function arrowGeometry(): THREE.BufferGeometry {
  // Unit arrow along +X, centered on the origin, lying flat on the ground.
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.1);
  s.lineTo(0.15, -0.1);
  s.lineTo(0.15, -0.5);
  s.lineTo(0.5, 0);
  s.lineTo(0.15, 0.5);
  s.lineTo(0.15, 0.1);
  s.lineTo(-0.5, 0.1);
  s.closePath();
  const g = new THREE.ShapeGeometry(s);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** Distance along a ray (in the box's frame, the box's middle at the origin) to a box this big, or Infinity. */
export function rayBox(o: THREE.Vector3, d: THREE.Vector3, sx: number, sy: number, sz: number): number {
  let t0 = 0;
  let t1 = Infinity;
  for (const [p, v, h] of [[o.x, d.x, sx / 2], [o.y, d.y, sy / 2], [o.z, d.z, sz / 2]] as const) {
    if (Math.abs(v) < 1e-9) {
      if (Math.abs(p) > h) return Infinity;
      continue;
    }
    t0 = Math.max(t0, Math.min((-h - p) / v, (h - p) / v));
    t1 = Math.min(t1, Math.max((-h - p) / v, (h - p) / v));
  }
  return t0 <= t1 ? t0 : Infinity;
}

export function createRenderer(
  host: HTMLElement,
  getBuildings: () => readonly Building[],
  getDebris: () => readonly Piece[] = () => [],
  getSettled: () => { pieces: readonly Piece[]; dropped: number; hidden: readonly number[] } = () => ({ pieces: [], dropped: 0, hidden: [] }),
  /** Detailed houses (Spec 09 slice B) and the detail spot, if any. */
  getDetail: () => { view: DetailView; spot: { x: number; z: number; r: number } | null } | null = () => null,
  /** The town's trees (Spec 15), if any. */
  getTrees: () => TreeStand | null = () => null,
  /** Debris aloft (Spec 04 v3.0) and the version of its last step (Spec 06 v1.31). */
  getAloft: () => { pieces: readonly Piece[]; version: number } = () => ({ pieces: [], version: 0 }),
  /** The tornado's mature core radius (m), for framing the start view (REND-17): while it spins
   *  up the core is wider than it will be. Defaults to the current radius. */
  /** The other building types (Spec 22), if any. */
  getBlocks: () => readonly BlockBuilding[] = () => [],
  /** Power poles and vehicles (Spec 23), if any; and of a generated town what has joined the storm (Spec 24). */
  getStreet: () => { poles: PoleStand | null; vehicles: VehicleYard | null } & Partial<Joined> = () => ({ poles: null, vehicles: null }),
  /** Will a render hook draw most frames? Then the page's own buffer has neither edge smoothing nor depth (REND-42). */
  hooked = false,
): SimRenderer {
  // Logarithmic depth: debris lies millimetres above the ground hundreds of metres away, which a
  // linear 1 m–30 km depth buffer can't separate (pieces flickered in and out as the camera moved).
  const renderer = new THREE.WebGLRenderer({ antialias: !hooked, depth: !hooked, logarithmicDepthBuffer: true });
  // (counts every texture and render target from here on, three.js's own included)
  const gpuTally = installGpuTally(renderer.getContext() as WebGL2RenderingContext);
  let renderHook: RenderHook | null = null;
  let hookCovers = (): boolean => false;
  const smooth = hooked ? createSmoothScreen(renderer) : null;
  const plainRender: RenderPass = (s, c) => {
    if (smooth && s === scene && renderer.getRenderTarget() === null) smooth.render(s, c);
    else renderer.render(s, c);
  };
  let pixelRatioCap: number = QUALITY_TIERS.high.pixelRatioCap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY_TIERS.high.pixelRatioCap));
  // A lost WebGL context (Spec 21, MOB-13): the sim runs on, the view waits, then rebuilds.
  const restoring = document.createElement("div");
  restoring.className = "view-restoring";
  restoring.textContent = "Restoring the view…";
  restoring.hidden = true;
  host.appendChild(restoring);
  const restoredCbs: (() => void)[] = [];
  const cardName = createCardName(renderer.getContext() as WebGL2RenderingContext);
  const guard = new ContextGuard(renderer.domElement, {
    onLost: () => {
      restoring.hidden = false;
      gpuTally.reset();
      cardName.forget();
    },
    onRestored: () => (restoring.hidden = true),
    rebuild: () => {
      // three.js re-uploads its textures and buffers; what lives in render targets is rebuilt
      dust.points.geometry.attributes.position!.needsUpdate = true;
      leaves.points.geometry.attributes.position!.needsUpdate = true;
      leaves.points.geometry.attributes.color!.needsUpdate = true;
      env.ground.restored();
      town?.view?.restored();
      land?.view.restored();
      for (const cb of restoredCbs) cb();
    },
  });
  renderer.setSize(host.clientWidth, host.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Linear tone mapping so the Brightness control can scale exposure.
  renderer.toneMapping = THREE.LinearToneMapping;
  renderer.toneMappingExposure = 1;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, host.clientWidth / host.clientHeight, 1, 30000);
  const env = createEnvironment(scene, rowSender(renderer), renderer.capabilities.maxTextureSize);
  const baseSky = (scene.background as THREE.Color).clone();

  // Wind arrows.
  const fieldOpts = { spacing: RENDER.arrowGridSpacing, range: RENDER.arrowRange, height: RENDER.arrowHeight };
  const field = createArrowField(fieldOpts);
  const arrows = new THREE.InstancedMesh(
    arrowGeometry(),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false }),
    field.count,
  );
  arrows.frustumCulled = false;
  const color = new THREE.Color();
  for (let k = 0; k < field.count; k++) arrows.setColorAt(k, color.setHex(0xffffff));
  scene.add(arrows);

  // Houses.
  const houses = createHouseLayer();
  scene.add(houses.group);
  const blocks = createBlockLayers();
  scene.add(blocks.group);
  const trees = createTreeLayer();
  scene.add(trees.group);
  const poles = createPoleLayer();
  scene.add(poles.group);
  const vehicles = createVehicleLayer();
  scene.add(vehicles.group);
  let damageColors = false;
  /** The generated town (REND-50): its threads, and what draws it once they have told what it is. */
  let town: { id: GeneratedId; source: TileSource; view: TownView | null } | null = null;
  /** The land round a hand-made town, and the trees it was fitted to. */
  let handTown = false;
  let land: { view: HandGround; key: string } | null = null;
  let landFor: readonly TreeSpec[] | null = null;
  function showLand(): void {
    const specs = handTown && !town ? (getTrees()?.specs ?? null) : null;
    if (specs !== landFor) {
      landFor = specs;
      // (The same town again after a restart: its land stays.)
      const key = specs && `${specs.length}:${getBuildings().length}:${specs[0]?.x}:${specs[specs.length - 1]?.x}:${specs[specs.length - 1]?.z}`;
      if (key !== (land?.key ?? null)) {
        if (land) {
          env.ground.setHand(null);
          land.view.dispose();
          land = null;
        }
        if (specs && key) {
          land = { key, view: new HandGround(texelSender(renderer), handTownOf(getBuildings(), getBlocks(), specs)) };
          env.ground.setHand(land.view);
        }
      }
    }
    land?.view.update();
  }

  // Flying debris.
  const debris = createDebrisLayer(DEBRIS.cap);
  const settledLayer = createSettledLayer();
  scene.add(settledLayer.group);
  let debrisScale = 1;
  scene.add(debris.mesh);
  // Debris aloft (Spec 06 v1.31): its own layer, rewritten when the sim steps it (every 0.1 s).
  const aloftLayer = createAloftLayer(ALOFT.cap);
  scene.add(aloftLayer.mesh);
  // Paper and insulation in the air as puffs of what each tracer stands for (Spec 06 v1.33).
  const puffs = createLightPuffLayer(LIGHT.cap);
  scene.add(puffs.points);
  // The glass of broken windows (Spec 06 v1.52).
  const shards = createShardLayer(QUALITY_TIERS.high.shardCap);
  scene.add(shards.mesh);
  const bufSize = new THREE.Vector2();

  // R_max ring.
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.985, 1.0, 128).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  ring.position.y = 2;
  scene.add(ring);

  // Detailed houses, and a dashed ring around the detail spot.
  const detail = createDetailLayer();
  let memberStyle: MemberStyle | null = null;
  let arrowCenter: { x: number; z: number } | null = null;
  let styleDirty = false;
  let styledAt = 0;
  scene.add(detail.group);
  const spotRing = new THREE.Mesh(
    new THREE.RingGeometry(0.97, 1.0, 96).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.6, depthWrite: false }),
  );
  spotRing.visible = false;
  scene.add(spotRing);

  // Funnel.
  const funnel = createFunnel();
  scene.add(funnel.mesh);

  // Dust tracers.
  const dust = createDustLayer(RENDER.tracerCap, RENDER.tracerSize);
  scene.add(dust.points);
  // Stripped leaves (Spec 15 v1.8, TREE-17).
  const leaves = createLeafLayer(QUALITY_TIERS.high.leafCap);
  scene.add(leaves.points);

  // Probe markers.
  const hoverRing = new THREE.Mesh(
    new THREE.RingGeometry(6, 9, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }),
  );
  hoverRing.position.y = 1;
  hoverRing.visible = false;
  scene.add(hoverRing);
  const pinMeshes: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 50, 8), mat);
    pole.position.y = 25;
    const head = new THREE.Mesh(new THREE.SphereGeometry(5, 16, 12), mat);
    head.position.y = 52;
    g.add(pole, head);
    g.visible = false;
    scene.add(g);
    pinMeshes.push(g);
  }

  // Free camera (Spec 06 v1.7): orbit, map-style pan along the ground, zoom to the cursor,
  // keyboard flying; never below eye height.
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  // Any view angle (looking up from street level too); the floors below keep it above ground.
  controls.maxPolarAngle = Math.PI;
  controls.minDistance = CAMERA.minDistance;
  controls.maxDistance = CAMERA.maxDistance;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  // Map-style: left-drag (one finger) slides over the ground; right-drag (or Ctrl/⌘/Shift +
  // left-drag) turns the camera in place (handled below, not OrbitControls' orbit, which swings
  // the camera around a possibly far-off point).
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  // One finger pans; two and three are the gestures in ui/touch.ts (Spec 21), each locked to one
  // class, which OrbitControls' combined dolly-and-pan isn't.
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: null };
  controls.enableRotate = false;
  const turnKeys: TurnKeys = { left: false, right: false, up: false, down: false };
  let turnFrom: { x: number; y: number } | null = null;
  const turn = (yaw: number, pitch: number) => {
    const t = lookStep(camera.position, controls.target, yaw, pitch);
    controls.target.set(t.x, t.y, t.z);
    camera.lookAt(controls.target);
  };
  const keys: FlyKeys = { ...NO_KEYS };
  // The keys work whatever has focus (side panel included) except a text field being typed in
  // (REND-16); Enter or Escape there ends typing. Captured on window so a focused control
  // (a menu's arrow keys, a slider) can't act on them first.
  const typing = (e: KeyboardEvent) => isTyping(e.target as HTMLInputElement | null);
  const clearKeys = () => releaseAll(keys, turnKeys);
  const onKey = (down: boolean) => (e: KeyboardEvent) => {
    if (down && typing(e) && (e.key === "Enter" || e.key === "Escape")) {
      (e.target as HTMLElement).blur();
      return;
    }
    if (keyEvent(keys, turnKeys, e, down, typing(e))) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const keyDown = onKey(true);
  const keyUp = onKey(false);
  // Focus leaving the page doesn't always blur the window (tab switch, an embedding app):
  // stop flying then too, since the key-ups go elsewhere.
  const onVisibility = () => {
    if (document.visibilityState !== "visible") clearKeys();
  };
  window.addEventListener("keydown", keyDown, true);
  window.addEventListener("keyup", keyUp, true);
  window.addEventListener("blur", clearKeys);
  document.addEventListener("visibilitychange", onVisibility);
  const onFocusOut = (e: FocusEvent) => {
    if (!e.relatedTarget) clearKeys();
  };
  document.addEventListener("focusout", onFocusOut);
  let movedCb: (() => void) | null = null;
  const leaveFollow = () => {
    if (!follow) return;
    follow = false;
    followTurnFrom = null;
    movedCb?.();
  };
  // A pan (plain left-drag, one finger) stops following the tornado once the pointer moves;
  // orbiting and zooming keep following.
  let panFrom: { x: number; y: number } | null = null;
  const onPointer = (e: PointerEvent) => {
    const modified = e.shiftKey || e.ctrlKey || e.metaKey;
    panFrom = e.button === 0 && !modified ? { x: e.clientX, y: e.clientY } : null;
    turnFrom = e.button === 2 || (e.button === 0 && modified) ? { x: e.clientX, y: e.clientY } : null;
  };
  const onPointerMove = (e: PointerEvent) => {
    if (turnFrom) {
      // Mouse-look: move right to look right, up to look up.
      const k = CAMERA.turnPerPixel;
      const dx = e.clientX - turnFrom.x;
      const dy = e.clientY - turnFrom.y;
      if (dx || dy) {
        if (!keepsFollow("turn")) leaveFollow();
        turn(-dx * k, -dy * k);
      }
      turnFrom = { x: e.clientX, y: e.clientY };
    }
    if (panFrom && Math.hypot(e.clientX - panFrom.x, e.clientY - panFrom.y) > 4) {
      panFrom = null;
      if (!keepsFollow("slide")) leaveFollow();
    }
  };
  const onPointerUp = () => {
    panFrom = null;
    turnFrom = null;
  };
  renderer.domElement.addEventListener("pointerdown", onPointer);
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("pointerup", onPointerUp);
  let lastFrame = performance.now();
  /** A double tap's flight (Spec 21): from and to, and when it started (ms). */
  let flight: { c0: THREE.Vector3; t0: THREE.Vector3; c1: THREE.Vector3; t1: THREE.Vector3; start: number } | null = null;

  /** The point (on the ground) of the first typed building a ray enters before `max`, or null: its
   *  walls and roof as one box, while any of its roof stands. */
  function nearestBlock(o: THREE.Vector3, d: THREE.Vector3, max: number): Vec3 | null {
    let best = max;
    let out: Vec3 | null = null;
    for (const b of getBlocks()) {
      if (b.roofDown >= b.nx * b.nz || b.rolledAt >= 0) continue;
      const a = worldToBlock(b, o.x, o.y, o.z);
      const e = worldToBlock(b, o.x + d.x, o.y + d.y, o.z + d.z);
      let t0 = 0;
      let t1 = best;
      for (const [p, q, lo, hi] of [[a.x, e.x, -b.width / 2, b.width / 2], [a.y, e.y, 0, b.height + b.rise], [a.z, e.z, -b.depth / 2, b.depth / 2]] as const) {
        const v = q - p;
        if (Math.abs(v) < 1e-9) {
          if (p < lo || p > hi) t1 = -1;
          continue;
        }
        t0 = Math.max(t0, Math.min((lo - p) / v, (hi - p) / v));
        t1 = Math.min(t1, Math.max((lo - p) / v, (hi - p) / v));
      }
      if (t0 >= t1) continue;
      best = t0;
      // Just inside, so the point is the building's.
      out = { x: o.x + d.x * (t0 + 0.05), y: 0, z: o.z + d.z * (t0 + 0.05) };
    }
    return out;
  }

  /** The first pole or vehicle a ray meets before `max`, unless a standing house hides it. */
  function nearestStreet(o: THREE.Vector3, d: THREE.Vector3, max: number): { t: number; at: PickPoint } | null {
    const street = getStreet();
    let best = max;
    let at: PickPoint | null = null;
    street.vehicles?.states.forEach((s, i) => {
      const v = VEHICLES[street.vehicles!.specs[i]!.kind];
      const [x, y, z] = [s.pos[0] - o.x, s.pos[1] - o.y, s.pos[2] - o.z];
      const along = x * d.x + y * d.y + z * d.z;
      if (along < 0 || along > best + v.length || x * x + y * y + z * z - along * along > (v.length * v.length + v.width * v.width + v.height * v.height) / 4) return;
      const back = new THREE.Quaternion(...s.q).invert();
      const t = rayBox(new THREE.Vector3(-x, -y, -z).applyQuaternion(back), d.clone().applyQuaternion(back), v.length, v.height, v.width);
      if (t < best) {
        best = t;
        at = { x: s.pos[0], y: 0, z: s.pos[2], vehicle: i };
      }
    });
    street.poles?.specs.forEach((p, i) => {
      const s = street.poles!.states[i]!;
      const foot = new THREE.Vector3(...(s.dod < 4 ? ([p.x, 0, p.z] as const) : s.pos));
      if (foot.distanceToSquared(o) > (best + POLES.height) ** 2) return;
      const top = new THREE.Vector3(0, POLES.height, 0).applyQuaternion(polePose(street.poles!, i, Infinity).rot).add(foot);
      const on = new THREE.Vector3();
      const gap = poleGap(o, d, foot, top, on);
      const t = on.distanceTo(o);
      // (Thin, so a little forgiving: 4 px or so.)
      if (gap < 0.25 + 0.004 * t && t < best) {
        best = t;
        at = { x: foot.x, y: 0, z: foot.z, pole: i };
      }
    });
    if (!at) return null;
    for (const b of getBuildings()) {
      if (b.dod >= 8) continue;
      const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
      const turned = (x: number, y: number, z: number) => new THREE.Vector3(c * x - s * z, y, s * x + c * z);
      if (rayBox(turned(o.x - b.x, o.y - b.roofHeight / 2, o.z - b.z), turned(d.x, d.y, d.z), b.width, b.roofHeight, b.depth) < best - 0.1) return null;
    }
    return { t: best, at };
  }

  const raycaster = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();

  let follow = false;
  /** Tornado center at the last frame (follow moves the camera by how far it went). */
  let followFrom: { x: number; z: number } | null = null;
  /** Sim time at the last frame (it going backwards means a new run). */
  let followTime = 0;
  let recenter = false;
  /** The eased turn to the core after follow is turned on (REND-19): where it started looking. */
  let followTurnFrom: { x: number; y: number; z: number } | null = null;
  let turnStart = 0;
  let placed = false;
  // The frame test's (Spec 18): the parts left out, and whether the drawing buffer is held at a size of its own.
  const skipped = new Set<ScenePart>();
  const inView = new THREE.Frustum();
  const seen = new THREE.Matrix4();
  let fullShapes = false;
  let fixedBuffer = false;
  const onePixel = new Uint8Array(4);
  let layers: Layers = { arrows: false, funnel: true, tracers: true, debris: true };
  const smoother = createDisplaySmoother();
  // Bodies between the sim's states (REND-40).
  const way = createClearWay();
  const flying = createPieceView(way);
  const [treeBodies, poleBodies, carBodies] = [createTreeView(way), createPoleView(way), createVehicleView(way)];
  let lastState: SimSnapshot | null = null;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  return {
    draw(prev, curr, alpha) {
      if (!guard.beforeDraw()) return;
      // the tornado played back smoothly between the sim's frames (REND-26)
      const shown = smoother.show(prev, curr, alpha, performance.now() / 1000);
      const s = shown.tornado;
      const t = shown.time;
      // Steady wind (the lab, Spec 13): no vortex to draw.
      const steady = !!curr.tornado.tunnel;
      const active = s.vMax > 0.5 && !steady;
      // ...and so are the bodies in its wind (REND-40)
      if (curr !== lastState) {
        lastState = curr;
        way.note(getBuildings(), getBlocks(), curr.time, town ? getStreet().altered?.at : undefined);
        flying.state(getDebris(), curr.time);
        treeBodies.state(getTrees(), curr.time);
        poleBodies.state(getStreet().poles, curr.time);
        carBodies.state(getStreet().vehicles, curr.time);
      }
      const inAir = flying.show(t);
      for (const b of [treeBodies, poleBodies, carBodies]) b.show(t);

      // The camera first: what is drawn, and in which shapes, goes by where it is in this very picture (REND-50, REND-51).
      if (!placed) {
        // Over the town center, facing where the tornado spawns (REND-17).
        const sp = Math.hypot(s.velocity.x, s.velocity.z);
        const dir = sp > 1e-9 ? { x: s.velocity.x / sp, z: s.velocity.z / sp } : { x: 1, z: 0 };
        const v = startView(startPoint(s.center, dir), s.center, dir, curr.cloudBase);
        controls.target.set(v.target.x, v.target.y, v.target.z);
        camera.position.set(v.camera.x, v.camera.y, v.camera.z);
        camera.lookAt(controls.target);
        placed = true;
      } else if (follow) {
        // Follow: carry the camera along as the tornado moves, keeping the view you chose
        // (turned, zoomed or tilted) rather than pulling it back onto the center. A new run
        // (sim time going backwards) jumps the tornado to its start: not a move to follow
        // (REND-18).
        const d = followDelta(followFrom, s.center, curr.time < followTime);
        controls.target.x += d.x;
        controls.target.z += d.z;
        camera.position.x += d.x;
        camera.position.z += d.z;
        // Turning follow on: the camera stays put and turns to the core, eased (REND-19).
        if (recenter) {
          followTurnFrom = { x: controls.target.x, y: controls.target.y, z: controls.target.z };
          turnStart = performance.now();
          recenter = false;
        }
        if (followTurnFrom) {
          followTurnFrom.x += d.x;
          followTurnFrom.z += d.z;
          const hx = controls.target.x - camera.position.x;
          const hz = controls.target.z - camera.position.z;
          const hl = Math.hypot(hx, hz);
          const heading = hl > 1e-9 ? { x: hx / hl, z: hz / hl } : { x: 0, z: -1 };
          const to = aimAtCore(camera.position, s.center, heading);
          const tt = (performance.now() - turnStart) / 1000;
          const p = turnToward(camera.position, followTurnFrom, to, tt);
          controls.target.set(p.x, p.y, p.z);
          camera.lookAt(controls.target);
          if (tt >= CAMERA.followTurnTime) followTurnFrom = null;
        }
      } else {
        followTurnFrom = null;
      }
      followFrom = { x: s.center.x, z: s.center.z };
      followTime = curr.time;
      // A double tap's flight, eased (Spec 21).
      if (flight) {
        const u = Math.min(1, (performance.now() - flight.start) / (TOUCH.flyTime * 1000));
        const e = u * u * (3 - 2 * u);
        camera.position.lerpVectors(flight.c0, flight.c1, e);
        controls.target.lerpVectors(flight.t0, flight.t1, e);
        if (u >= 1) flight = null;
      }
      // Keyboard flying (real time, not sim time: the camera moves while paused too).
      const now = performance.now();
      const fdt = Math.min((now - lastFrame) / 1000, 0.1);
      lastFrame = now;
      const yawKeys = (turnKeys.left ? 1 : 0) - (turnKeys.right ? 1 : 0);
      const pitchKeys = (turnKeys.up ? 1 : 0) - (turnKeys.down ? 1 : 0);
      if (yawKeys || pitchKeys) {
        if (!keepsFollow("turn")) leaveFollow();
        turn(yawKeys * CAMERA.turnRate * fdt, pitchKeys * CAMERA.turnRate * fdt);
      }
      const mv = flyStep(keys, fdt, camera.position, controls.target);
      if (Math.abs(mv.camera.x - camera.position.x) + Math.abs(mv.camera.z - camera.position.z) > 1e-9 && !keepsFollow("move")) leaveFollow();
      // While following, zoom heads straight at the core rather than the cursor (REND-19).
      controls.zoomToCursor = !follow;
      camera.position.set(mv.camera.x, mv.camera.y, mv.camera.z);
      controls.target.set(mv.target.x, mv.target.y, mv.target.z);
      controls.update();
      // Floors: zooming toward the cursor can carry either below them.
      if (controls.target.y < 0) controls.target.y = 0;
      if (camera.position.y < CAMERA.minHeight) camera.position.y = CAMERA.minHeight;

      // Arrows.
      arrows.visible = layers.arrows;
      if (layers.arrows) {
        computeArrowField(s, curr.terrain, fieldOpts, field, arrowCenter ?? s.center);
        for (let k = 0; k < field.count; k++) {
          const v = field.speed[k]!;
          const len = arrowLength(v, RENDER.maxArrowLength);
          const width = RENDER.maxArrowWidth * (0.3 + 0.7 * (len / RENDER.maxArrowLength));
          pos.set(field.x[k]!, RENDER.arrowDrawHeight, field.z[k]!);
          q.setFromAxisAngle(up, field.angle[k]!);
          scl.set(Math.max(len, 0.01), 1, width);
          arrows.setMatrixAt(k, m.compose(pos, q, scl));
          arrows.setColorAt(k, color.setHex(arrowColor(v)));
        }
        arrows.instanceMatrix.needsUpdate = true;
        if (arrows.instanceColor) arrows.instanceColor.needsUpdate = true;
      }

      ring.visible = active;
      ring.scale.set(s.rMax, 1, s.rMax);
      ring.position.set(s.center.x, 2, s.center.z);

      env.update(s.center, steady ? 60 : s.rMax, curr.cloudBase);
      env.ground.setCover(curr.groundCover);
      env.ground.setRoughness(!!layers.roughness, curr.terrain, curr.tornado, curr.time);
      env.ground.setPeakWind(!!layers.peakWind);
      env.ground.setTrack(curr.groundTrack, camera.position);
      // Houses and trees in simpler shapes from where on it doesn't show (REND-45).
      const eye = { ...camera.position, far: fullShapes ? Infinity : simpleFrom(camera.fov, renderer.getDrawingBufferSize(bufSize).y) };
      // (What has joined the storm. A town's other homes are drawn with their tiles.)
      const { tiles, altered } = getStreet();
      const joined = town && tiles && altered ? { tiles, altered } : null;
      if (town) {
        if (!town.view && town.source.head) {
          town.view = createTownView(town.source, town.source.head, texelSender(renderer));
          scene.add(town.view.group);
          env.ground.setTown(town.view);
        }
        env.ground.follow(camera.position.x, camera.position.z);
        if (town.view && !skipped.has("tiles")) town.view.update(camera, eye, renderer.getDrawingBufferSize(bufSize).y, joined);
      }
      showLand();
      if (land) env.ground.follow(camera.position.x, camera.position.z);
      if (!skipped.has("houses")) houses.sync(joined ? joined.altered.homes : getBuildings(), damageColors, eye);
      if (!skipped.has("buildings")) blocks.sync(getBlocks(), damageColors, layers.debris ? inAir : [], layers.debris ? getSettled() : undefined, t, eye);
      if (!skipped.has("trees")) trees.sync(getTrees(), t, damageColors, treeBodies, eye);
      if (!skipped.has("street")) {
        const street = getStreet();
        poles.sync(street.poles, t, damageColors, renderer.getDrawingBufferSize(bufSize).y, poleBodies);
        vehicles.sync(street.vehicles, camera.position, damageColors, carBodies);
      }
      // Of all that, only what can be in the picture is drawn (REND-51).
      camera.updateMatrixWorld();
      inView.setFromProjectionMatrix(seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const layer of [blocks, trees, vehicles]) layer.show(inView);
      for (const layer of [houses, poles]) layer.show(inView, eye.far);
      const det = getDetail();
      if (det) {
        detail.sync(det.view, damageColors);
        // Member styles (the lab): a few times a second, and once when cleared.
        const nowMs = performance.now();
        if (styleDirty || (memberStyle && nowMs - styledAt > 200)) {
          detail.setStyle(memberStyle);
          detail.restyle(det.view);
          styledAt = nowMs;
          styleDirty = false;
        }
      }
      spotRing.visible = !!det?.spot;
      if (det?.spot) {
        const r = det.spot.r + 12; // around the houses, not through them
        spotRing.scale.set(r, 1, r);
        spotRing.position.set(det.spot.x, 1.5, det.spot.z);
      }
      const pieces = layers.debris && !skipped.has("debris");
      debris.mesh.visible = pieces;
      settledLayer.group.visible = pieces;
      aloftLayer.mesh.visible = pieces;
      puffs.points.visible = pieces;
      shards.mesh.visible = pieces;
      shards.update(t, blocks.takeBroken(), s, curr.terrain, curr.cloudBase, way);
      shards.look(camera, renderer.getDrawingBufferSize(bufSize).y, renderer.getPixelRatio());
      if (pieces) {
        debris.sync(inAir, debrisScale);
        const up = getAloft();
        aloftLayer.sync(up.pieces, up.version, debrisScale, t);
        puffs.sync(up.pieces, up.version, debrisScale, t);
        puffs.update(t, camera, renderer.getDrawingBufferSize(bufSize).y, renderer.getPixelRatio());
        const st = getSettled();
        settledLayer.sync(st.pieces, debrisScale, st.dropped, st.hidden, eye);
      }

      // (What the storm layer draws in its own way isn't brought up to date, REND-41.)
      const covered = !!renderHook && hookCovers();
      if (covered) smooth?.release();
      funnel.mesh.visible = layers.funnel && !steady && !covered;
      if (funnel.mesh.visible) funnel.update(s, curr.cloudBase, t, curr.terrain);

      // Tracers advance with sim time; a restart (time going backwards) clears them.
      const specks = !skipped.has("dust");
      dust.points.visible = layers.tracers && !steady && specks && !covered;
      if (dust.points.visible) dust.update(t, s, curr.terrain, curr.cloudBase);
      else dust.rest();
      if (specks) leaves.update(t, trees.takeLeafLoss(), s, curr.terrain, curr.cloudBase);
      leaves.points.visible = layers.debris && specks;

      if (renderHook) renderHook({ renderer, scene, camera, snapshot: { ...curr, tornado: s, time: t }, render: plainRender });
      else plainRender(scene, camera);
    },
    setRenderHook(hook, covers = () => false) {
      renderHook = hook;
      hookCovers = covers;
    },
    resize(width, height) {
      if (fixedBuffer) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    },
    setFollow(f) {
      // Turning follow on brings the tornado back to the middle of the view once.
      if (f && !follow) recenter = true;
      follow = f;
    },
    lookAt(x, z, distance) {
      follow = false;
      placed = true;
      controls.target.set(x, 3, z);
      // From the south-west, about 35° above the horizon.
      camera.position.set(x - distance * 0.55, distance * 0.6, z + distance * 0.58);
      controls.update();
    },
    touchCamera(o) {
      if (o.kind === "pinch") {
        flight = null;
        // Toward the ground under the fingers, as the wheel zooms to the cursor; straight at
        // the core while following (REND-19).
        let p: THREE.Vector3;
        if (follow) p = controls.target.clone();
        else {
          const r = renderer.domElement.getBoundingClientRect();
          raycaster.setFromCamera(new THREE.Vector2(((o.mid.x - r.left) / r.width) * 2 - 1, -((o.mid.y - r.top) / r.height) * 2 + 1), camera);
          p = raycaster.ray.intersectPlane(groundPlane, hit)?.clone() ?? raycaster.ray.at(camera.position.distanceTo(controls.target), new THREE.Vector3());
        }
        const d = camera.position.distanceTo(controls.target);
        const k = Math.min(Math.max(1 / o.factor, CAMERA.minDistance / Math.max(d, 1e-6)), CAMERA.maxDistance / Math.max(d, 1e-6));
        camera.position.sub(p).multiplyScalar(k).add(p);
        controls.target.sub(p).multiplyScalar(k).add(p);
        return;
      }
      if (o.kind === "twist" || o.kind === "tilt") {
        if (!keepsFollow("turn")) leaveFollow();
      } else if (o.kind === "height") {
        if (!keepsFollow("height")) leaveFollow();
      } else return;
      flight = null;
      const s = touchCameraStep(o, camera.position, controls.target);
      camera.position.set(s.camera.x, s.camera.y, s.camera.z);
      controls.target.set(s.target.x, s.target.y, s.target.z);
      camera.lookAt(controls.target);
    },
    flyTo(p) {
      leaveFollow();
      follow = false;
      const to = new THREE.Vector3(p.x, p.y, p.z);
      const c1 = camera.position.clone().sub(to).multiplyScalar(TOUCH.flyKeep).add(to);
      // not closer than the zoom limit, not below eye height
      if (c1.distanceTo(to) < CAMERA.minDistance) c1.sub(to).setLength(CAMERA.minDistance).add(to);
      c1.y = Math.max(c1.y, CAMERA.minHeight);
      flight = { c0: camera.position.clone(), t0: controls.target.clone(), c1, t1: to, start: performance.now() };
    },
    setTouchPanLocked(locked) {
      controls.enablePan = !locked;
    },
    setQuality(q) {
      if (q.pixelRatioCap !== pixelRatioCap && !fixedBuffer) {
        pixelRatioCap = q.pixelRatioCap;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatioCap));
        renderer.setSize(host.clientWidth, host.clientHeight);
      }
      dust.setCap(q.dustCap);
      leaves.setCap(q.leafCap);
      shards.setCap(q.shardCap);
      trees.setDetail(q.treeDetail);
      vehicles.setDetail(q.treeDetail);
    },
    gpuBytes() {
      return gpuTally.bytes();
    },
    gpuName: () => cardName.get(),
    bufferSize() {
      const v = renderer.getDrawingBufferSize(new THREE.Vector2());
      return { w: v.x, h: v.y };
    },
    onContextRestored(cb) {
      restoredCbs.push(cb);
    },
    startOver() {
      placed = false;
    },
    setView(position, target) {
      follow = false;
      placed = true;
      controls.target.set(target.x, target.y, target.z);
      camera.position.set(position.x, position.y, position.z);
      controls.update();
    },
    testing: {
      setBuffer(size) {
        fixedBuffer = !!size;
        const { w, h } = size ?? { w: host.clientWidth, h: host.clientHeight };
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(size ? 1 : Math.min(window.devicePixelRatio, pixelRatioCap));
        // (Its place on the page stays the window's.)
        renderer.setSize(w, h, !size);
      },
      takeDrawStats() {
        const { info } = renderer;
        info.autoReset = false;
        const { calls, triangles } = info.render;
        info.reset();
        return { calls, triangles };
      },
      tileStats: () => town?.view?.stats() ?? null,
      buffers() {
        const out: Record<string, number> = {};
        const named = new Map<THREE.Object3D, string>([[houses.group, "homes"], [blocks.group, "buildings"], [trees.group, "trees"], [poles.group, "poles"], [vehicles.group, "vehicles"], [settledLayer.group, "at rest"], ...(town?.view ? [[town.view.group, "tiles"] as const] : [])]);
        const had = new Set<unknown>();
        for (const top of scene.children)
          top.traverse((o) => {
            const m = o as THREE.InstancedMesh;
            for (const a of [...Object.values(m.geometry?.attributes ?? {}), m.instanceMatrix, m.instanceColor]) {
              const { array } = (a as THREE.InterleavedBufferAttribute | undefined)?.data ?? (a as THREE.BufferAttribute | undefined) ?? {};
              if (!array || had.has(array.buffer)) continue;
              had.add(array.buffer);
              const name = named.get(top) ?? "other";
              out[name] = (out[name] ?? 0) + array.buffer.byteLength;
            }
          });
        return { ...out, "ground marks": env.ground.trackBytes() };
      },
      fullShapes(on) {
        fullShapes = on;
      },
      finish() {
        const gl = renderer.getContext();
        renderer.setRenderTarget(null);
        // (Reading a pixel back waits for all queued work; Chrome's gl.finish returns at once.)
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, onePixel);
      },
      skip(part, off) {
        if (off) skipped.add(part);
        else skipped.delete(part);
        const groups: Partial<Record<ScenePart, THREE.Object3D[]>> = { houses: [houses.group], buildings: [blocks.group], trees: [trees.group], street: [poles.group, vehicles.group], tiles: town?.view ? [town.view.group] : [] };
        for (const g of groups[part] ?? []) g.visible = !off;
      },
    },
    setArrowCenter(c) {
      arrowCenter = c ? { x: c.x, z: c.z } : null;
    },
    setLayers(l) {
      layers = { ...l };
    },
    setTown(id) {
      if ((town?.id ?? null) === id) return;
      if (land) {
        land.view.dispose();
        [land, landFor] = [null, null];
      }
      env.ground.setTown(null);
      if (town?.view) town.view.dispose();
      else town?.source.dispose();
      town = id && { id, source: threadSource(id), view: null };
    },
    setHandTown(on) {
      handTown = on;
    },
    setDamageColors(on) {
      damageColors = on;
    },
    setDebrisScale(scale) {
      debrisScale = scale;
    },
    setInflow(dpd) {
      funnel.setInflow(dpd);
    },
    setBrightness(exposure) {
      renderer.toneMappingExposure = exposure;
      // The sky and fog color aren't tone-mapped; scale them to match.
      const sky = baseSky.clone().multiplyScalar(exposure);
      scene.background = sky;
      if (scene.fog) (scene.fog as THREE.Fog).color.copy(sky);
    },
    pickMember(ndcX, ndcY) {
      raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
      for (const h of raycaster.intersectObjects(detail.group.children, false)) {
        if (h.instanceId === undefined) continue;
        const m = detail.memberAt(h.object, h.instanceId);
        if (m) return { ...m, point: { x: h.point.x, y: h.point.y, z: h.point.z } };
      }
      return null;
    },
    setMemberStyle(style) {
      memberStyle = style;
      styleDirty = true;
    },
    pick(ndcX, ndcY) {
      raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
      // A wall or roof of a standing typed building (Spec 22), seen before the ground behind it.
      const ray = raycaster.ray;
      const onGround = ray.intersectPlane(groundPlane, hit) !== null;
      const ground = onGround ? ray.origin.distanceTo(hit) : Infinity;
      const street = nearestStreet(ray.origin, ray.direction, Math.min(ground + 1, 1500));
      const block = nearestBlock(ray.origin, ray.direction, street ? street.t : ground);
      if (!block && street) return street.at;
      if (block) return block;
      if (!onGround) return null;
      const half = town ? Infinity : RENDER.groundSize / 2;
      if (Math.abs(hit.x) > half || Math.abs(hit.z) > half) return null;
      return { x: hit.x, y: 0, z: hit.z };
    },
    setProbes(hover, pins) {
      hoverRing.visible = hover !== null;
      if (hover) hoverRing.position.set(hover.x, 1, hover.z);
      pinMeshes.forEach((g, i) => {
        const p = pins[i];
        g.visible = !!p;
        if (p) {
          g.position.set(p.point.x, 0, p.point.z);
          for (const c of g.children) ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setHex(p.color);
        }
      });
    },
    onCameraMoved(cb) {
      movedCb = cb;
    },
    cameraPose() {
      const p = camera.position;
      const t = controls.target;
      return { position: { x: p.x, y: p.y, z: p.z }, target: { x: t.x, y: t.y, z: t.z } };
    },
    dispose() {
      window.removeEventListener("keydown", keyDown, true);
      window.removeEventListener("keyup", keyUp, true);
      window.removeEventListener("blur", clearKeys);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("focusout", onFocusOut);
      renderer.domElement.removeEventListener("pointerdown", onPointer);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
