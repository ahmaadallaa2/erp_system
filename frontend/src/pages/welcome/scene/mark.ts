import { Color, ExtrudeGeometry, Group, Mesh, ShaderMaterial, Shape, Vector2, Vector3 } from "three";
import markSvg from "../../../../shared/assets/wethaq-mark.svg?raw";
import type { SceneColors } from "./colors";
import { boundsOf, pathsOf } from "./svg";
import { DIAMOND_START, LOCK, progress, pull, STROKES_LOCK, STROKES_START } from "./timeline";

/** The mark is drawn on a 56 unit square. */
const SVG_SIZE = 56;
const DEPTH = 9;
const BEVEL = 0.9;

/** Where each piece starts, in units of the SVG from its place in the mark, and how far it is turned. */
const PIECES: { color: "green" | "white" | "gold"; from: Vector3; turn: Vector3; start: number; lock: number }[] = [
  { color: "green", from: new Vector3(-30, -9, 6), turn: new Vector3(0.35, 1.25, 0.3), start: STROKES_START, lock: STROKES_LOCK },
  { color: "white", from: new Vector3(31, 7, -4), turn: new Vector3(-0.3, -1.35, -0.26), start: STROKES_START, lock: STROKES_LOCK },
  { color: "gold", from: new Vector3(3, 25, 12), turn: new Vector3(0.5, 2.6, 0.5), start: DIAMOND_START, lock: LOCK },
];

const VERTEX = /* glsl */ `
  varying vec3 vNormalV;
  varying vec3 vAt;
  void main() {
    vNormalV = normalize(normalMatrix * normal);
    vec4 at = modelViewMatrix * vec4(position, 1.0);
    vAt = at.xyz;
    gl_Position = projectionMatrix * at;
  }
`;

/* A face turned to the viewer has exactly the colour of the SVG, so the locked mark is the mark. */
const FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uInk;
  uniform vec3 uFlashColor;
  uniform float uFlash;
  varying vec3 vNormalV;
  varying vec3 vAt;
  const vec3 KEY = vec3(-0.42, 0.62, 0.66);
  void main() {
    vec3 n = normalize(vNormalV);
    float key = max(dot(n, KEY), 0.0) / KEY.z;
    float facing = clamp(n.z, 0.0, 1.0);
    float light = mix(0.14 + 0.62 * key, 1.0, smoothstep(0.93, 1.0, facing));
    vec3 color = mix(uInk, uColor, clamp(light, 0.0, 1.0));
    float gleam = pow(max(dot(reflect(normalize(vAt), n), KEY), 0.0), 24.0) * (1.0 - smoothstep(0.985, 1.0, facing));
    color += (0.35 + 0.65 * uColor) * gleam * 0.55 + uFlashColor * uFlash;
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

/** The mark in three pieces, facing +z, `size` high. */
export function createMark(colors: SceneColors, size: number) {
  const group = new Group();
  const scale = size / SVG_SIZE;
  group.scale.setScalar(scale);
  const flash = { value: 0 };

  const pieces = pathsOf(markSvg).map(([contour], i) => {
    const piece = PIECES[i];
    const box = boundsOf(contour);
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2;
    // The bevel is cut into the outline (bevelOffset), so the silhouette stays the one of the SVG. SVG y points down.
    const geometry = new ExtrudeGeometry(new Shape(contour.map(([x, y]) => new Vector2(x - cx, cy - y))), {
      depth: DEPTH - 2 * BEVEL, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelOffset: -BEVEL, bevelSegments: 1,
    });
    geometry.translate(0, 0, -(DEPTH - BEVEL)); // the front face lies in the plane of the drawing
    const material = new ShaderMaterial({
      uniforms: { uColor: { value: colors[piece.color] }, uInk: { value: colors.ink.clone().lerp(colors[piece.color], 0.12) }, uFlashColor: { value: new Color(colors.gold) }, uFlash: flash },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    const mesh = new Mesh(geometry, material);
    group.add(mesh);
    return { ...piece, mesh, home: new Vector3(cx - SVG_SIZE / 2, SVG_SIZE / 2 - cy, 0) };
  });

  return {
    group,
    update(t: number) {
      for (const p of pieces) {
        const apart = 1 - pull(progress(t, p.start, p.lock));
        const drift = Math.sin(t * 1.3 + p.home.x) * apart;
        p.mesh.position.copy(p.home).addScaledVector(p.from, apart);
        p.mesh.position.y += drift;
        p.mesh.rotation.set(p.turn.x * apart, (p.turn.y + drift * 0.12) * apart, p.turn.z * apart);
      }
      const since = t - LOCK;
      flash.value = since > 0 ? 0.35 * Math.exp(-since * 5) : 0;
      // The blow of the last piece: the whole mark gives a little and comes to rest.
      const give = since > 0 ? Math.exp(-since * 6) * Math.sin(since * 20) : 0;
      group.scale.setScalar(scale * (1 - 0.035 * give));
    },
    dispose() {
      for (const p of pieces) {
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
      }
    },
  };
}
