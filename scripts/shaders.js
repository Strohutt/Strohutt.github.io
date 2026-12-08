import { SCENE, SLOPE, STATUS, LINKS, BILLBOARD } from './props.js';

const f = n => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const vec2 = ([x, y]) => `vec2(${f(x)}, ${f(y)})`;
const [TL, TR, BR, BL] = BILLBOARD.quad.map(vec2);

export const BEACONS = [[947, 370], [1178, 338]];
export const BLOOM = { width: 567, height: 400 };

export const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
uniform float uFlip;
void main() {
  vUv = aPos * 0.5 + 0.5;
  vUv.y = mix(vUv.y, 1.0 - vUv.y, uFlip);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const SHARED = `
precision highp float;
precision highp int;
const vec2 SIZE = vec2(${f(SCENE.width)}, ${f(SCENE.height)});
const float SLOPE = ${f(SLOPE)};
const vec3 BEACON_RED = vec3(0.89, 0.21, 0.17);

uniform sampler2D uScene;
uniform sampler2D uIds;
uniform sampler2D uState;
uniform sampler2D uCover0;
uniform sampler2D uCover1;
uniform sampler2D uCover2;
uniform float uLetter[7];
uniform float uLetterX[8];
uniform vec3 uLetterColor;
uniform vec3 uSignColor;
uniform float uSignLit;
uniform float uBoard;
uniform float uBoardGain;
uniform vec4 uFlipState;
uniform vec2 uBeacon;

int cellAt(vec2 p) {
  vec4 t = texelFetch(uIds, ivec2(p), 0);
  return int(t.r * 255.0 + 0.5) + int(t.g * 255.0 + 0.5) * 256;
}

float letterPower(float x) {
  float power = 0.0;
  for (int i = 0; i < 7; i++) {
    if (x >= uLetterX[i] && x < uLetterX[i + 1]) power = uLetter[i];
  }
  return power;
}

vec2 boardUv(vec2 p) {
  float v = (p.y - ${TL}.y) / (${BL}.y - ${TL}.y);
  float u = 0.0;
  for (int i = 0; i < 2; i++) {
    float left = mix(${TL}.x, ${BL}.x, v);
    float right = mix(${TR}.x, ${BR}.x, v);
    u = (p.x - left) / (right - left);
    float top = mix(${TL}.y, ${TR}.y, u);
    float bottom = mix(${BL}.y, ${BR}.y, u);
    v = (p.y - top) / (bottom - top);
  }
  return vec2(u, v);
}

vec3 cover(float index, vec2 uv, float lod) {
  if (index < 0.5) return textureLod(uCover0, uv, lod).rgb;
  if (index < 1.5) return textureLod(uCover1, uv, lod).rgb;
  return textureLod(uCover2, uv, lod).rgb;
}

vec3 billboard(vec2 uv, float lod) {
  if (uFlipState.w > 0.5) {
    return mix(cover(uFlipState.x, uv, lod), cover(uFlipState.y, uv, lod), uFlipState.z);
  }
  const float SLATS = 11.0;
  float slat = floor(uv.x * SLATS);
  float x = fract(uv.x * SLATS);
  float turn = clamp(uFlipState.z * 1.7 - slat / SLATS * 0.7, 0.0, 1.0);
  turn = turn * turn * (3.0 - 2.0 * turn);
  float edge = 1.0 - turn;
  vec3 c = x < edge
    ? cover(uFlipState.x, vec2((slat + x / max(edge, 1e-3)) / SLATS, uv.y), lod) * mix(1.0, 0.25, turn)
    : cover(uFlipState.y, vec2((slat + (x - edge) / max(1.0 - edge, 1e-3)) / SLATS, uv.y), lod) * mix(0.25, 1.0, turn);
  return c * (1.0 - 0.45 * smoothstep(0.44, 0.5, abs(x - 0.5)));
}

float boardFrame(vec2 uv) {
  vec2 edge = min(uv, 1.0 - uv) * vec2(${f(BILLBOARD.w)}, ${f(BILLBOARD.h)});
  return smoothstep(2.5, 4.0, min(edge.x, edge.y));
}

float inBoard(vec2 uv) {
  return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
}
`;

export const FRAG_LIGHT = `#version 300 es
${SHARED}
in vec2 vUv;
out vec4 outColor;

void main() {
  vec2 p = vUv * SIZE;
  vec3 light = vec3(0.0);

  vec4 props = textureLod(uScene, vUv, 2.0);
  light += props.g * letterPower(p.x) * uLetterColor * 1.25;
  light += props.b * uSignColor * uSignLit * 0.3;

  vec2 b = boardUv(p);
  light += inBoard(b) * billboard(b, 2.0) * uBoard * uBoardGain * 0.5;

  for (int i = 0; i < 2; i++) {
    vec2 at = i == 0 ? ${vec2(BEACONS[0])} : ${vec2(BEACONS[1])};
    light += BEACON_RED * uBeacon[i] * smoothstep(7.0, 1.0, length(p - at)) * 1.6;
  }
  outColor = vec4(light, 1.0);
}`;

export const FRAG_PRINT = `#version 300 es
${SHARED}
uniform sampler2D uMasks;
uniform sampler2D uStatusText;
uniform sampler2D uBloom;
uniform vec4 uView;
uniform float uLod;
uniform float uPx;
uniform float uDrift;
uniform vec3 uCity;
uniform vec3 uSkyTop;
uniform vec3 uSkyGlow;
uniform float uGlowX;
uniform vec3 uStatus;
uniform vec2 uLinkHover;
uniform sampler2D uInteriors;
in vec2 vUv;
out vec4 outColor;

float maxOf(vec3 c) { return max(c.r, max(c.g, c.b)); }

vec3 room(vec2 p, vec3 col) {
  int cell = cellAt(p);
  if (cell == 0) return col;
  vec4 state = texelFetch(uState, ivec2(cell, 0), 0);
  float power = maxOf(state.rgb);
  vec4 glass = textureLod(uInteriors, p / SIZE, uLod);
  if (power <= 0.0 || glass.a <= 0.0) return col;

  float light = glass.r / glass.a;
  if (state.a > 0.0) {
    float walked = (state.a * 255.0 - 128.0) * 0.3;
    light *= 1.0 - textureLod(uInteriors, (p - vec2(walked, 0.0)) / SIZE, uLod).b;
  }
  return mix(col, state.rgb / power * light * 0.97, glass.a * power);
}

float statusInk(vec2 p) {
  vec2 q = vec2(p.x - ${f(STATUS.x)}, p.y - ${f(STATUS.y)} - (p.x - ${f(STATUS.x)}) * SLOPE);
  if (q.x < ${f(STATUS.pad)} || q.x > ${f(STATUS.w - STATUS.pad)} || q.y < 0.0 || q.y > ${f(STATUS.h)}) return 0.0;
  float x = q.x - ${f(STATUS.pad)} + uStatus.x;
  if (uStatus.z > 0.0) x = mod(x, uStatus.z);
  if (x < 0.0 || x > uStatus.y) return 0.0;
  return textureLod(uStatusText, vec2(x / ${f(STATUS.sheet)}, q.y / ${f(STATUS.h)}), uLod).r;
}

void main() {
  vec2 p = uView.xy + vUv * uView.zw;
  vec2 uv = p / SIZE;

  float sky = texture(uMasks, uv).r;
  vec4 print = textureLod(uScene, uv, uLod);
  if (sky > 0.004 && uDrift >= 0.0) {
    float phase = fract(uDrift);
    vec2 reach = vec2(38.0, 1.5) / SIZE * sky;
    float a = textureLod(uScene, uv - reach * (phase - 0.5), uLod).r;
    float b = textureLod(uScene, uv - reach * (fract(phase + 0.5) - 0.5), uLod).r;
    print.r = mix(b, a, 1.0 - abs(1.0 - 2.0 * phase));
  }
  float ink = print.r * (1.0 - statusInk(p));

  float low = exp(-max(0.3 - uv.y, 0.0) * 8.5);
  float along = exp(-pow((uv.x - uGlowX) / 0.3, 2.0));
  vec3 skyTint = mix(uSkyTop, uSkyGlow, low * (0.35 + 0.65 * along));
  vec3 col = ink * mix(uCity, skyTint, sky);

  col = room(p, col);

  vec2 b = boardUv(p);
  col = mix(col, billboard(b, uLod) * uBoardGain * vec3(1.0, 0.97, 0.92) * boardFrame(b), inBoard(b) * uBoard);

  float face = print.g * letterPower(p.x);
  col = mix(col, uLetterColor * 0.97, face);

  float slope = (p.x - ${f(LINKS[0].x)}) * SLOPE;
  float hover = p.y < ${f(LINKS[0].y - 12)} + slope ? 0.0 : p.y < ${f(LINKS[1].y - 6)} + slope ? uLinkHover.x : uLinkHover.y;
  col = mix(col, uSignColor * ink * (0.84 + 0.14 * hover), print.b * uSignLit);

  for (int i = 0; i < 2; i++) {
    vec2 at = i == 0 ? ${vec2(BEACONS[0])} : ${vec2(BEACONS[1])};
    col = mix(col, BEACON_RED * 1.1, smoothstep(3.4, 1.8, length(p - at)) * min(uBeacon[i], 1.0));
  }

  vec3 halo = textureLod(uBloom, uv, 1.2).rgb;
  vec3 pool = textureLod(uBloom, uv, 2.6).rgb + textureLod(uBloom, uv, 4.0).rgb * 0.7;
  col += (halo * 0.17 + pool * ink * 0.85) * (1.0 - 0.9 * face);

  outColor = vec4(col, 1.0);
}`;
