import type { Face3 } from './geometry.js';
import { type Bounds2, bounds2, dot, insidePolygon, type Point2, tidy, type Vec3 } from './math.js';
import type { Scene, SceneElement } from './scene.js';

/**
 * An axonometric picture: every face of every visible exact prism, projected
 * parallel, back faces dropped, sorted far to near (painter's algorithm).
 *
 * The projection is exact; the **order is not always right**. Sorting whole
 * faces by their mean depth is the painter's algorithm, and it has known
 * limits: two faces that overlap on screen can be ordered wrongly when one is
 * long and the other short (a long wall's side face against a short column),
 * faces that pierce each other cannot be ordered at all, and cyclic overlaps
 * (three beams lying on each other in a ring) have no correct order. For
 * prisms that do not intersect — walls, slabs, spaces of a clean model — it is
 * right almost everywhere, and wrong ordering only ever swaps which colour is
 * on top, never moves an edge. There is no z-buffer because the view is drawn
 * as SVG, without WebGL.
 */

export interface AxoOptions {
  /** Rotation about the vertical axis, in degrees. 45 = from the south-west. */
  yaw?: number;
  /** Angle of view above the horizon, in degrees. 90 = straight down. */
  pitch?: number;
  visible?: ReadonlySet<string>;
  highlight?: ReadonlySet<string>;
  /** Drop faces turned away from the viewer. On by default (closed prisms). */
  cull?: boolean;
}

/** Isometric: equal foreshortening on all three axes. */
export const ISOMETRIC = { yaw: 45, pitch: (Math.atan(1 / Math.SQRT2) * 180) / Math.PI };

export interface AxoFace {
  /** The face id of the scene (`key/prism/u|o|s…`); `keyOfId()` gives the element. */
  id: string;
  key: string;
  globalId: string;
  ifcClass: string;
  kind: 'raum' | 'bauteil';
  source: 'koerper' | 'huellquader';
  side: Face3['side'];
  /** Screen coordinates in m, x to the right, **y downwards** (SVG/canvas). */
  outer: Point2[];
  holes: Point2[][];
  /** Mean distance from the viewer, larger = farther. The sort key. */
  depth: number;
  /** Cosine between the outward normal and the view direction, 0…1 — for shading. */
  facing: number;
  /** Outward normal in world coordinates. */
  normal: Vec3;
  highlighted: boolean;
}

export interface AxoView {
  yaw: number;
  pitch: number;
  /** Back to front: draw in this order. */
  faces: AxoFace[];
  bounds: Bounds2;
  /** Faces dropped as back faces. */
  culled: number;
  /** Visible elements without an exact shape, with the reason. */
  notDrawn: { key: string; globalId: string; classLabel: string; reason: string }[];
}

/** The projection, as a function — for an app that wants to project its own points. */
export function projector(yawDegrees: number, pitchDegrees: number) {
  const psi = (yawDegrees * Math.PI) / 180;
  const theta = (pitchDegrees * Math.PI) / 180;
  const cp = Math.cos(psi);
  const sp = Math.sin(psi);
  const ct = Math.cos(theta);
  const st = Math.sin(theta);
  /** Unit vector from the scene towards the viewer. */
  const toViewer: Vec3 = { x: -ct * sp, y: -ct * cp, z: st };
  const project = (p: Vec3) => {
    const x = p.x * cp - p.y * sp;
    const y = p.x * sp + p.y * cp;
    const up = p.z * ct + y * st;
    return { x: tidy(x), y: tidy(-up), depth: y * ct - p.z * st };
  };
  return { project, toViewer };
}

export function axoView(scene: Scene, options: AxoOptions = {}): AxoView {
  const yaw = options.yaw ?? ISOMETRIC.yaw;
  const pitch = options.pitch ?? ISOMETRIC.pitch;
  const cull = options.cull ?? true;
  const { project, toViewer } = projector(yaw, pitch);
  const isVisible = (e: SceneElement) => !options.visible || options.visible.has(e.key);

  const faces: AxoFace[] = [];
  let culled = 0;
  for (const e of scene.elements) {
    if (!isVisible(e)) continue;
    const prisms = e.status === 'exakt' ? e.prisms : e.box ? [e.box] : [];
    for (const prism of prisms) {
      for (const face of prism.faces) {
        const facing = dot(face.normal, toViewer);
        if (cull && facing <= 1e-9) {
          culled += 1;
          continue;
        }
        const outer = face.outer.map(project);
        faces.push({
          id: face.id,
          key: e.key,
          globalId: e.globalId,
          ifcClass: e.ifcClass,
          kind: e.kind,
          source: prism.source,
          side: face.side,
          outer: outer.map(({ x, y }) => ({ x, y })),
          holes: face.holes.map((ring) => ring.map(project).map(({ x, y }) => ({ x, y }))),
          depth: outer.reduce((sum, p) => sum + p.depth, 0) / outer.length,
          facing: Math.max(0, Math.min(1, facing)),
          normal: face.normal,
          highlighted: options.highlight?.has(e.key) ?? false,
        });
      }
    }
  }

  // Far to near; equal depth falls back to the id so the order is stable.
  faces.sort((l, r) => r.depth - l.depth || (l.id < r.id ? -1 : l.id > r.id ? 1 : 0));

  return {
    yaw,
    pitch,
    faces,
    bounds: bounds2(faces.flatMap((f) => f.outer)),
    culled,
    notDrawn: scene.elements
      .filter((e) => e.status !== 'exakt' && isVisible(e))
      .map((e) => ({
        key: e.key,
        globalId: e.globalId,
        classLabel: e.classLabel,
        reason: e.reason,
      })),
  };
}

/** The frontmost face under a screen point, or `null` — the reverse of the drawing order. */
export function hitTestAxo(view: AxoView, point: Point2): AxoFace | null {
  for (let i = view.faces.length - 1; i >= 0; i -= 1) {
    const face = view.faces[i] as AxoFace;
    if (insidePolygon(face.outer, face.holes, point)) return face;
  }
  return null;
}
