/**
 * GLSL for the hero terrain. See terrain-scene.ts for how the passes fit together.
 *
 * The world has no end in z, the way the camera flies. The maps hold WORLD units
 * of it and wrap round: a row of texels is reused for the land WORLD further on
 * as soon as its own land is behind the camera.
 */

import { LANDS_GLSL } from './lands';

/** Width of the land, and the length of it the maps hold at a time. */
export const WORLD = 24;
export const W = WORLD.toFixed(1);

/** How far the valley has wandered from x = 0. terrain-scene.ts flies along the same curve. */
export const valleyX = (z: number): number => 1.15 * Math.sin(z * 0.23) + 0.7 * Math.sin(z * 0.097 + 1.3);
export const VALLEY = /* glsl */ `
float valleyX(float z) { return 1.15 * sin(z * 0.23) + 0.7 * sin(z * 0.097 + 1.3); }
`;

/** Houses stand this far from the middle of the river, this high above it. */
export const PLOT_X = 0.53;
export const PLOT_H = '0.046';

export const FULLSCREEN_VERTEX = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
}
`;

// ------------------------------------------------------------------- bake ---

/** Which land a texel stands for. uFirst is the first row, counted from z = 0, of the strip being made. */
const BAKE_COMMON = /* glsl */ `
uniform int uFirst;
uniform int uSize;
const float WORLD = ${W};
float texel() { return WORLD / float(uSize); }
vec2 land() {
  int row = int(gl_FragCoord.y);
  int ahead = ((row - uFirst) % uSize + uSize) % uSize;
  return vec2(gl_FragCoord.x * texel() - 0.5 * WORLD, (float(uFirst + ahead) + 0.5) * texel());
}
ivec2 wrap(ivec2 c) { return ivec2(clamp(c.x, 0, uSize - 1), (c.y % uSize + uSize) % uSize); }
`;

/** Pass 1: the lie of the land either side of a winding valley with lakes in it, for each landscape in turn. */
export const BAKE_BASE = BAKE_COMMON + VALLEY + LANDS_GLSL + /* glsl */ `
out vec4 o;
// Gradient noise: value noise has its crests on the lattice, and ridges show it.
float gnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define G(c) dot(hash22(i + c) * 2.0 - 1.0, f - c)
  return mix(mix(G(vec2(0.0)), G(vec2(1.0, 0.0)), u.x), mix(G(vec2(0.0, 1.0)), G(vec2(1.0)), u.x), u.y);
}
// Ridged multifractal: detail gathers on the crests and leaves the valleys smooth.
float alps(vec2 p) {
  float sum = 0.0, a = 0.56, w = 1.0;
  for (int i = 0; i < 7; i++) {
    float n = 1.0 - min(1.0, abs(gnoise(p)) * 1.55);
    n *= n * w;
    w = saturate(n * 1.9);
    sum += n * a;
    a *= 0.47;
    p = ROT * p * 2.07 + 11.3;
  }
  return sum;
}
// Long round backs.
float hills(vec2 q, float side, float floor_) {
  float h = 0.72 + 1.5 * gnoise(q * 0.40 + 3.0) + 0.42 * gnoise(q * 1.05 + 9.0) + 0.10 * gnoise(q * 2.6);
  return mix(floor_, max(h, 0.10), smoothstep(0.08, 0.95, side));
}
// Mesas: a plateau cut back in steps, and a few buttes left standing in front of it.
float canyon(vec2 p, float side, float floor_) {
  float up = smoothstep(0.15, 0.62, side + 0.34 * gnoise(p * 0.85 + 9.0));
  float top = 1.55 + 1.1 * gnoise(p * 0.21 + 31.0);
  float t = up * top;
  float butte = smoothstep(0.17, 0.25, gnoise(p * 0.62 + 50.0)) * smoothstep(0.16, 0.26, side);
  t = max(t, butte * (0.95 + 0.9 * gnoise(p * 0.3 + 5.0)));
  float step_ = 0.31, k = t / step_;
  t = step_ * (floor(k) + smoothstep(0.42, 0.92, fract(k))) + 0.05 * gnoise(p * 3.0);
  return max(floor_ * (1.0 - up) * 0.8, 0.0) + t + min(floor_, 0.0) * (1.0 - smoothstep(0.0, 0.05, t));
}
// Limestone towers out of a flat plain.
float towers(vec2 p, float floor_, float side) {
  float h = mix(floor_, 0.07 + 0.11 * gnoise(p * 1.3), smoothstep(0.1, 0.5, side));
  vec2 w = p + 0.10 * vec2(gnoise(p * 3.1), gnoise(p * 3.1 + 20.0));
  vec2 cell = floor(w * 0.95);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    vec2 c = cell + vec2(i, j), r = hash22(c + 13.0);
    vec2 at = (c + 0.25 + 0.5 * r) / 0.95;
    float wide = 0.26 + 0.30 * r.x;
    float clear = abs(at.x - valleyX(at.y)) - wide;
    float tall = (0.75 + 1.75 * r.y * r.y) * smoothstep(0.45, 1.3, clear);
    float d = length(w - at) / wide;
    if (tall > 0.0 && d < 1.0) h = max(h, tall * pow(1.0 - d * d * d, 0.55));
  }
  return h;
}
void main() {
  vec2 p = land();
  Where here = whereAt(p);
  vec2 q = p + 0.55 * vec2(gnoise(p * 0.45 + 3.1), gnoise(p * 0.45 + 17.7));

  // Steep and close on the right; the left opens out, and keeps the page's words on calm ground.
  float cx = p.x - valleyX(p.z_) + 0.35 * gnoise(p * 0.7 + 40.0);
  float side = cx > 0.0 ? cx / 4.6 : -cx / 6.2;
  float rise = smoothstep(0.08, 1.45, side);

  float range = alps(q * 0.235 + vec2(4.0, 0.0));
  float mass = 0.62 + 0.75 * (gnoise(p * 0.11 + 7.0) + 0.5);
  float peaks = 3.3 * (range - 0.12) * mass + 0.25 * smoothstep(0.3, 1.4, side);

  float floor_ = 0.05 + 0.34 * gnoise(p * 0.55 + 23.0) + 0.10 * gnoise(p * 1.9);
  floor_ -= 0.14 * (1.0 - smoothstep(0.0, 0.34, side));
  // The river itself: always open water, because the camera flies up it.
  float river = abs(p.x - valleyX(p.z_));
  floor_ = min(floor_, 0.30);
  floor_ = mix(min(floor_, -0.13), floor_, smoothstep(0.24, 0.62 + 0.25 * gnoise(p * 1.7 + 60.0), river));
  float alps_ = share(here, 0), arctic = share(here, 4);
  float h = 0.0;
  if (alps_ + arctic > 0.0) h += alps_ * mix(floor_, peaks, rise) + arctic * mix(floor_, peaks * 1.12 - 0.10, smoothstep(0.05, 1.15, side));
  if (share(here, 1) > 0.0) h += share(here, 1) * hills(q, side, floor_);
  if (share(here, 2) > 0.0) h += share(here, 2) * canyon(p, side, floor_);
  if (share(here, 3) > 0.0) h += share(here, 3) * towers(p, floor_, side);
  // Flat shores: the land meets the water gently.
  h = h > 0.0 ? h * smoothstep(-0.10, 0.30, h) : h;
  o = vec4(h, 0.0, 0.0, 1.0);
}
`.replaceAll('p.z_', 'p.y');

/**
 * Pass 2: gullies. Stripes of cosine running down the slope, each octave
 * branching off the one before it (after Clay John's erosion noise), so water
 * looks to have cut them. Far too dear per frame, nothing at all once.
 */
export const BAKE_ERODE = BAKE_COMMON + VALLEY + /* glsl */ `
uniform sampler2D uBase;
uniform vec4 uHomes;         // the two houses nearest this strip: z and which bank, twice
out vec4 o;

vec3 gully(vec2 p, vec2 dir) {
  vec2 ip = floor(p);
  vec2 fp = fract(p);
  vec3 va = vec3(0.0);
  float wt = 0.0;
  for (int i = -2; i <= 1; i++) {
    for (int j = -2; j <= 1; j++) {
      vec2 c = vec2(i, j);
      vec2 pp = fp - c - hash22(ip + c) * 0.5 - 0.25;
      float w = exp(-dot(pp, pp) * 2.0);
      wt += w;
      float m = dot(pp, dir) * TAU;
      va += vec3(cos(m), -sin(m) * dir) * w;
    }
  }
  return va / wt;
}

float base(ivec2 c) { return texelFetch(uBase, wrap(c), 0).r; }

// A house gets level ground to stand on, a beach in front and dry land behind.
float plot(vec2 p, float h, vec2 home) {
  float across = (p.x - valleyX(p.y)) * home.y;
  float there = (1.0 - smoothstep(0.15, 0.42, abs(p.y - home.x))) * smoothstep(0.24, 0.32, across);
  if (there <= 0.0) return h;
  float level = mix(-0.10, ${PLOT_H}, smoothstep(0.27, 0.42, across));
  float back = max(across - ${(PLOT_X + 0.13).toFixed(2)}, 0.0);
  return mix(h, clamp(h, level + back * 0.10, level + back * 1.1), there);
}

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  const int R = 7;
  float h = base(c);
  vec2 g = vec2(base(c + ivec2(R, 0)) - base(c - ivec2(R, 0)),
                base(c + ivec2(0, R)) - base(c - ivec2(0, R))) / (2.0 * float(R) * texel());
  vec2 p = land();

  float steep = length(g);
  float a = 0.5 * smoothstep(0.05, 0.7, h) * smoothstep(0.10, 0.9, steep);
  vec2 dir = vec2(g.y, -g.x) * min(1.0, 1.5 / max(steep, 0.001)) * 0.95;
  float f = 1.5;
  vec3 e = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    e += gully(p * f, dir + vec2(e.z, -e.y) * 1.1) * a;
    a *= 0.52;
    f *= 1.92;
  }
  float fine = fbm(p * 16.0, 4) - 0.47;
  h += e.x * 0.25 + fine * 0.045 * smoothstep(0.02, 0.5, h);
  h = plot(p, plot(p, h, uHomes.xy), uHomes.zw);
  o = vec4(h, 0.0, 0.0, 1.0);
}
`;

/** The height map again, in a format every GPU can filter. */
export const BAKE_COPY = /* glsl */ `
uniform sampler2D uExact;
out vec4 o;
void main() { o = texelFetch(uExact, ivec2(gl_FragCoord.xy), 0); }
`;

/** What blocks.ts wants to know about the land: the lowest and the highest point of each square. */
export const BAKE_RELIEF = /* glsl */ `
uniform sampler2D uExact;
out vec4 o;
void main() {
  int side = textureSize(uExact, 0).x, n = side / ${WORLD / 0.1875};
  ivec2 c = ivec2(gl_FragCoord.xy) * n;
  float low = 99.0, high = -99.0;
  // Well beyond each edge: far off the ground is drawn with few triangles, and its
  // walls lie a little off the true ones.
  int more = n / 2;
  for (int j = -more; j < n + more; j++) for (int i = -more; i < n + more; i++) {
    float h = texelFetch(uExact, ivec2(clamp(c.x + i, 0, side - 1), (c.y + j + side) % side), 0).r;
    low = min(low, h); high = max(high, h);
  }
  o = vec4(low, high, 0.0, 1.0);
}
`;

/**
 * Pass 3, twice: what the lighting needs. For a light that moves along one
 * bearing it is enough to know how high the land stands that way: whatever the
 * hour, a point is lit when the light is above its skyline.
 */
const SKYLINE = /* glsl */ `
uniform sampler2D uExact;    // full precision, for the normals
uniform sampler2D uHeight;   // filtered, for the marches
in vec2 vUv;
out vec4 o;
float H(vec2 uv) { return textureLod(uHeight, uv, 0.0).r; }
float E(ivec2 c) { return texelFetch(uExact, wrap(c), 0).r; }
float skyline(float h, vec2 way, float reach) {
  float top = 0.0, t = 0.018;
  for (int i = 0; i < 80; i++) {
    top = max(top, (H(vUv + way * t / WORLD) - h - 0.003) / t);
    t += 0.016 + t * 0.035;
    if (t > reach) break;
  }
  return top / (1.0 + top);
}
`;
/** normal.xz, the skyline toward the high sun, openness. */
export const BAKE_LIGHT = BAKE_COMMON + SKYLINE + /* glsl */ `
uniform vec2 uWay;           // the sun's bearing at midday
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec3 n = normalize(vec3(E(c - ivec2(1, 0)) - E(c + ivec2(1, 0)), 2.0 * texel(),
                          E(c - ivec2(0, 1)) - E(c + ivec2(0, 1))));
  float h = E(c);

  // Sky: how high the horizon stands, averaged round the compass.
  float open = 0.0;
  for (int i = 0; i < 12; i++) {
    float an = (float(i) + hash21(vec2(c))) / 12.0 * TAU;
    vec2 dir = vec2(cos(an), sin(an));
    float horizon = 0.0;
    for (int k = 1; k <= 7; k++) {
      float s = 0.025 * pow(1.75, float(k));
      horizon = max(horizon, (H(vUv + dir * s / WORLD) - h) / s);
    }
    open += 1.0 - horizon / sqrt(1.0 + horizon * horizon);
  }
  o = vec4(n.xz * 0.5 + 0.5, skyline(h, uWay, 4.5), open / 12.0);
}
`;
/** The skylines toward the sunset, and toward the sunrise and the moon. */
export const BAKE_LOW = BAKE_COMMON + SKYLINE + /* glsl */ `
uniform vec4 uWays;
void main() {
  float h = E(ivec2(gl_FragCoord.xy));
  o = vec4(skyline(h, uWays.xy, 2.5), skyline(h, uWays.zw, 2.5), 0.0, 1.0);
}
`;
