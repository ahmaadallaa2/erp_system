import {
  DataTexture, InstancedBufferGeometry, Mesh, NearestFilter, RedFormat, ShaderMaterial, UnsignedByteType, Vector2, Vector3,
  BufferAttribute,
} from "three";
import type { SceneColors } from "./colors";
import { wordGrid } from "./word";

/** The field in columns. Its light fades out before its edge, so the edge never shows. */
const COLS = 116;
const ROWS = 84;
/** The row of the field that lies on the middle of the word, counted from the far side. */
const MIDDLE_ROW = 46;

export const WORD_HEIGHT = 3.2;

/*
 * Every column is one instance of the same box and knows itself only by gl_InstanceID. Its height is a function of its
 * place and the time, so nothing is sent to the GPU per frame except a few numbers. A side asks for the height of the
 * column it faces, and the top for its four neighbours, which gives soft contact shadows without a shadow map.
 */
const VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uSinceLock;
  uniform float uWaveSpeed;
  uniform vec2 uWaveFrom;
  uniform sampler2D uWord;
  uniform vec2 uWordSize;
  uniform float uChart;
  uniform float uWave;
  uniform float uGrow;
  uniform float uSide;

  varying vec3 vNormalW;
  varying vec2 vPlace;
  varying vec2 vOnTop;
  varying vec4 vAround;
  varying float vY;
  varying float vHeight;
  varying float vFacing;
  varying float vLetter;
  varying float vCrest;
  varying float vBar;
  varying float vAnswer;

  const float GAP = 0.07;

  /* An example of a chart and not a figure: no numbers belong to these bars. Each is four columns wide, with two between. */
  const float BARS[7] = float[7](0.40, 0.54, 0.47, 0.66, 0.59, 0.80, 1.0);
  const float TALLEST = 24.0;

  float letterAt(vec2 p) {
    ivec2 c = ivec2(floor(p + uWordSize * 0.5));
    if (c.x < 0 || c.y < 0 || c.x >= int(uWordSize.x) || c.y >= int(uWordSize.y)) return 0.0;
    return texelFetch(uWord, c, 0).r;
  }

  float chance(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

  /* Which bar a column belongs to, counted in the direction of the text; -1 for none. */
  int barAt(vec2 p) {
    float x = p.x * uSide + 20.0;
    if (x < 0.0 || x > 40.0 || p.y < 2.0 || p.y > 5.0) return -1;
    float i = floor(x / 6.0);
    return x - i * 6.0 < 4.0 ? int(i) : -1;
  }

  /* x: height, y: how far the column has become part of the word, z: the crest of the wave over it, w: how far it is a bar */
  vec4 columnAt(vec2 p) {
    float letter = letterAt(p);
    float swell = sin(p.x * 0.21 + uTime * 0.55) * sin(p.y * 0.27 - uTime * 0.42) + 0.5 * sin((p.x + p.y) * 0.13 - uTime * 0.33);
    float d = distance(p, uWaveFrom);
    float since = uSinceLock - d / uWaveSpeed;
    float front = since * uWaveSpeed / 2.0;
    float crest = uSinceLock > 0.0 ? exp(-front * front) * exp(-d / 60.0) : 0.0;
    if (uWave >= 0.0) { /* a page that waits: lower and softer than the wave of the bond */
      float w = (uWave * uWaveSpeed - d) / 2.6;
      crest = max(crest, 0.42 * exp(-w * w) * exp(-d / 40.0));
    }
    float rise = since > 0.0 ? 1.0 - exp(-5.5 * since) * cos(7.5 * since) : 0.0;
    /* uneven like stone, and lower around the word, so nothing beside it competes */
    float aside = smoothstep(0.75, 1.5, length(p / vec2(24.0, 13.0)));
    float calm = 0.55 + 0.22 * swell + (0.25 + 1.35 * aside) * chance(p) * chance(p.yx + 3.1);
    /* From the word to the chart and back: the change runs through the columns in the direction of the text. */
    float turn = smoothstep(0.0, 1.0, uChart * 1.7 - 0.7 * clamp(p.x * uSide / 48.0 + 0.5, 0.0, 1.0));
    float risen = letter * rise * (1.0 - turn);
    int i = barAt(p);
    float bar = i < 0 ? 0.0 : turn;
    float height = mix(calm, ${WORD_HEIGHT.toFixed(1)}, risen) + crest * (4.2 - 2.2 * letter);
    if (i >= 0) height = mix(height, 0.6 + TALLEST * BARS[i] * uGrow, turn);
    return vec4(max(0.05, height), risen, crest, bar);
  }

  void main() {
    int row = ${ROWS} - 1 - gl_InstanceID / ${COLS}; /* nearest first: what is behind is then skipped by the depth test */
    int col = gl_InstanceID % ${COLS};
    vec2 p = vec2(float(col) - ${(COLS / 2 - 0.5).toFixed(1)}, float(row) - ${MIDDLE_ROW.toFixed(1)});

    vec4 me = columnAt(p);
    vHeight = me.x;
    vLetter = me.y;
    vCrest = me.z;
    vBar = me.w;
    vAnswer = barAt(p) == 6 ? 1.0 : 0.0;
    vPlace = p;
    vNormalW = normal;
    vOnTop = position.xz;
    if (normal.y > 0.5) {
      vAround = vec4(columnAt(p + vec2(-1.0, 0.0)).x, columnAt(p + vec2(1.0, 0.0)).x, columnAt(p + vec2(0.0, -1.0)).x, columnAt(p + vec2(0.0, 1.0)).x);
      vFacing = 0.0;
    } else {
      vAround = vec4(0.0);
      vFacing = columnAt(p + normal.xz).x;
    }
    vec3 at = vec3(p.x + position.x * (1.0 - GAP), position.y * me.x, p.y + position.z * (1.0 - GAP));
    vY = at.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uInk;
  uniform vec3 uNavy;
  uniform vec3 uWhite;
  uniform vec3 uGreen;
  uniform vec3 uGold;
  uniform vec3 uLamp;
  uniform float uLampPower;

  varying vec3 vNormalW;
  varying vec2 vPlace;
  varying vec2 vOnTop;
  varying vec4 vAround;
  varying float vY;
  varying float vHeight;
  varying float vFacing;
  varying float vLetter;
  varying float vCrest;
  varying float vBar;
  varying float vAnswer;

  /* how much a taller neighbour darkens this point of the top; near is 1 at the shared edge */
  float shade(float neighbour, float near) {
    return clamp((neighbour - vHeight) * 0.45, 0.0, 0.75) * near;
  }

  void main() {
    vec3 at = vec3(vPlace.x + vOnTop.x, vY, vPlace.y + vOnTop.y);
    vec3 toLamp = uLamp - at;
    float lampDistance = length(toLamp);
    float lamp = uLampPower * max(dot(vNormalW, toLamp / lampDistance), 0.0) * 260.0 / (120.0 + lampDistance * lampDistance);

    vec3 stone = mix(uInk, uNavy, 0.42);
    vec3 bar = mix(uGreen, uGold, vAnswer); /* the last bar is the answer */
    vec3 color;
    if (vNormalW.y > 0.5) {
      vec2 e = vOnTop + 0.5;
      float open = (1.0 - shade(vAround.x, 1.0 - e.x)) * (1.0 - shade(vAround.y, e.x)) * (1.0 - shade(vAround.z, 1.0 - e.y)) * (1.0 - shade(vAround.w, e.y));
      color = mix(mix(stone, uWhite, vLetter), mix(bar, uWhite, 0.25), vBar);
      color += uGreen * lamp * 0.34 * (1.0 - vLetter) * (1.0 - vBar);
      color *= open;
    } else {
      float toward = vNormalW.z > 0.5 ? mix(0.62, 0.92, vBar) : mix(0.34, 0.42, vBar);
      float seen = max(vHeight - vFacing, 0.001);
      float up = clamp((vY - vFacing) / seen, 0.0, 1.0);
      color = mix(mix(stone, uGreen, vLetter), bar, vBar) * toward * mix(0.18 + 0.82 * up * up, 0.34 + 0.66 * up, vBar);
      color += uGreen * lamp * 0.2 * up;
    }
    /* the wave is light passing through the columns: gold on its slopes, nearly white on its ridge */
    float glow = smoothstep(0.05, 0.75, vCrest);
    vec3 fire = mix(uGold, uWhite, 0.22 * smoothstep(0.45, 0.8, vCrest));
    color = mix(color, fire * (vNormalW.y > 0.5 ? 1.0 : 0.55), glow * 0.9);

    /* a pool of light around the word and the mark; everything beyond it is the ink of the page */
    vec2 r = (vPlace - vec2(0.0, -3.0)) / vec2(45.0, 32.0);
    float pool = max(1.0 - smoothstep(0.3, 1.0, length(r)), max(vLetter, vBar));
    gl_FragColor = vec4(mix(uInk, color, pool), 1.0);
    #include <colorspace_fragment>
  }
`;

/** A box without its bottom and its back, which are never seen: four faces, one unit wide, from 0 to 1 in height. */
function columnGeometry(): InstancedBufferGeometry {
  const h = 0.5;
  const faces: { n: [number, number, number]; v: [number, number, number][] }[] = [
    { n: [0, 1, 0], v: [[-h, 1, h], [h, 1, h], [h, 1, -h], [-h, 1, -h]] },
    { n: [0, 0, 1], v: [[-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h]] },
    { n: [1, 0, 0], v: [[h, 0, h], [h, 0, -h], [h, 1, -h], [h, 1, h]] },
    { n: [-1, 0, 0], v: [[-h, 0, -h], [-h, 0, h], [-h, 1, h], [-h, 1, -h]] },
  ];
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(faces.flatMap((f) => f.v.flat())), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(faces.flatMap((f) => [f.n, f.n, f.n, f.n].flat())), 3));
  geometry.setIndex(faces.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)));
  geometry.instanceCount = COLS * ROWS;
  return geometry;
}

/** The field of columns under the mark. */
export function createField(colors: SceneColors, waveFrom: Vector2, waveSpeed: number, lamp: Vector3) {
  const word = wordGrid();
  const texture = new DataTexture(word.cells, word.cols, word.rows, RedFormat, UnsignedByteType);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;

  const uniforms = {
    uTime: { value: 0 },
    uSinceLock: { value: -1 },
    uWaveSpeed: { value: waveSpeed },
    uWaveFrom: { value: waveFrom },
    uWord: { value: texture },
    uWordSize: { value: new Vector2(word.cols, word.rows) },
    uChart: { value: 0 },
    uWave: { value: -1 },
    uGrow: { value: 1 },
    uSide: { value: 1 },
    uInk: { value: colors.ink },
    uNavy: { value: colors.navy },
    uWhite: { value: colors.white },
    uGreen: { value: colors.green },
    uGold: { value: colors.gold },
    uLamp: { value: lamp },
    uLampPower: { value: 0 },
  };
  const material = new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT });
  const mesh = new Mesh(columnGeometry(), material);
  mesh.frustumCulled = false; // the box of the geometry is one column, not the field

  return {
    mesh,
    /** `drift` moves the stones gently, `sinceLock` is negative until the pieces lock, `glow` is the light of the mark on the field. */
    update(drift: number, sinceLock: number, glow: number) {
      uniforms.uTime.value = drift;
      uniforms.uSinceLock.value = sinceLock;
      uniforms.uLampPower.value = glow;
    },
    /** Seconds since a wave of a waiting page started; negative for none. */
    wave(since: number) {
      uniforms.uWave.value = since;
    },
    /** `amount` 0 is the word and 1 the chart; `grown` is the height of the bars; `rtl` puts the first bar on the right. */
    chart(amount: number, grown: number, rtl: boolean) {
      uniforms.uChart.value = amount;
      uniforms.uGrow.value = grown;
      uniforms.uSide.value = rtl ? -1 : 1;
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
