/**
 * GLSL for everything that lives in the valley: trees, houses, boats, deer,
 * grass, birds, mist, smoke and what hangs in the air. Instances find their own
 * place on the height map, so the CPU only says roughly where to look.
 */
import { PLOT_X, VALLEY, W } from './terrain.glsl';
import { LANDS_GLSL } from './lands';
import { FOREST } from './scene.glsl';

/**
 * The three skylines at a point that high above the ground. The higher up, the
 * lower the ridges stand, so the edge of a shadow wanders across whatever
 * stands in its way, and sunlight comes down a tree from the crown.
 */
const SKYLINES = /* glsl */ `
vec3 skylines(vec2 xz, float up) {
  vec2 uv = xz / ${W} + vec2(0.5, 0.0);
  vec3 s = vec3(textureLod(uLight, uv, 1.0).b, textureLod(uLowMap, uv, 1.0).rg);
  s = max(s / max(1.0 - s, 0.02) - max(up, 0.0) * 1.7, 0.0);
  return s / (1.0 + s);
}
`;

/** One tree per cell of a grid that stands still in the world. uDice holds the throws; terrain-scene.ts reads the same ones. */
const TREES = VALLEY + LANDS_GLSL + FOREST + /* glsl */ `
uniform sampler2D uHeight;
uniform sampler2D uLight;
uniform sampler2D uLowMap;
uniform sampler2D uDice;
uniform mat4  uViewProj;
uniform vec3  uEye;
uniform float uTime;
uniform float uCell;
struct Tree { int kind; vec3 at; float tall; vec4 dice; vec4 sky; };
bool tree(vec2 cell, out Tree t) {
  ivec2 id = ivec2(round(cell));
  t.dice = texelFetch(uDice, id & 255, 0);
  vec2 xz = (cell + t.dice.xy - 0.5) * uCell;
  vec2 uv = xz / ${W} + vec2(0.5, 0.0);
  float h = textureLod(uHeight, uv, 0.3).r;
  if (h < -0.01) return false;
  vec4 s = textureLod(uLight, uv, 2.0);
  vec2 n = s.xy * 2.0 - 1.0;
  Where w = whereAt(xz);
  float thick = TRAIT(WOOD, w);
  float stand = forest(vec3(xz.x, h, xz.y), sqrt(max(0.0, 1.0 - dot(n, n))), TRAIT(GREEN, w)) * clearing(xz, valleyX(xz.y));
  t.kind = kindAt(xz, t.dice);
  t.at = vec3(xz.x, h, xz.y);
  t.sky = vec4(s.z, textureLod(uLowMap, uv, 1.0).rg, s.w);
  float z2 = t.dice.z * t.dice.z;
  if (t.kind == 4) { t.tall = 0.010 + 0.030 * z2; return h < 0.06 || stand > 0.3; }
  t.tall = (0.046 + 0.052 * z2 + 0.010 * t.dice.x) * (0.6 + 0.4 * stand);
  if (t.kind == 3) { t.tall *= 0.75; return stand > 0.05 && t.dice.y < 0.45; }
  if (t.kind == 2) {
    t.tall *= 0.85;
    // In the Alps leaf trees keep to the water, where there is light.
    if (w.a == 0 && w.f < 0.5) return stand > 0.08 && h < 0.16;
  }
  return stand * (0.35 + 0.65 * thick) > 0.10 + 0.70 * t.dice.z;
}
// Each level of detail stands between two distances, a little different for every
// tree so that they change a few at a time. The next one is there in full before
// the last one goes.
uniform vec2 uRange;
float present(Tree t) {
  float d = distance(t.at, uEye), own = 0.80 + 0.40 * t.dice.x;
  return (uRange.x > 0.0 ? smoothstep(uRange.x * own - 0.30, uRange.x * own, d) : 1.0)
       * (1.0 - smoothstep(uRange.y * own, uRange.y * own + 0.30, d));
}
${SKYLINES}
// Gusts run through the forest as waves, and each tree also has its own sway.
vec2 wind(vec2 xz, float seed) {
  float gust = noise(xz * 1.6 - uTime * vec2(0.34, 0.16));
  return (0.03 + 0.15 * gust * gust) * (0.6 + 0.4 * sin(uTime * (1.3 + seed) + seed * 40.0)) * vec2(0.9, 0.42);
}
`;

/** Which cells have a tree, and of what kind, for blocks.ts to read back. One more than the kind; 0 is none. */
export const BAKE_PLANTS = TREES + /* glsl */ `
uniform int uFirst;
uniform int uSize;
out vec4 o;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec2 cell = vec2(at.x - uSize / 2, uFirst + ((at.y - uFirst) % uSize + uSize) % uSize);
  Tree t;
  o = vec4(0.0);
  if (!tree(cell, t)) return;
  // Leaf trees are birches in the mountains and spread out further down.
  Where w = whereAt(t.at.xz);
  int land = t.dice.x < w.f ? w.b : w.a;
  o.r = float((t.kind == 2 && (land == 2 || land == 3) ? 5 : t.kind) + 1) / 255.0;
}
`;

/** Trees too far off to see branches: three plain skirts each. Nearer than uNear the models stand instead. */
export const TREE_VERTEX = TREES + /* glsl */ `
layout(location = 0) in vec2 aCell;
uniform float uFlip;       // -1 to mirror in the lake
uniform int   uSides;      // six in three skirts, or four in one for those far off
uniform float uReach;      // where the forest ends, and the last trees shrink to nothing
out vec3 vWorld;
out vec3 vNormal;
out vec4 vSky;
out vec3 vKind;            // occlusion, tint, birch
out float vFade;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vWorld = vec3(0.0); vNormal = vec3(0.0, 1.0, 0.0); vSky = vec4(0.0); vKind = vec3(0.0); vFade = 0.0;
  vec2 cell = aCell;
  float away = distance(vec3(cell.x * uCell, 0.2, cell.y * uCell), uEye);
  float keep = 1.0 - smoothstep(uReach * 0.78, uReach, away);
  if (keep <= 0.0) return;
  Tree t;
  if (!tree(cell, t) || t.kind == 4) return;
  vFade = present(t);
  if (vFade <= 0.0) return;

  // Skirts, each narrower than the one below, none quite round.
  float birch = t.kind >= 2 ? 1.0 : 0.0, slim = t.kind == 1 ? 1.0 : 0.0;
  bool plain = uSides == 4;
  float sides = float(uSides);
  int v = gl_VertexID % (uSides * 3);
  float tier = float(gl_VertexID / (uSides * 3)) * 0.5;
  float tall = t.tall * keep;
  int corner = v % 3;
  float side = float(v / 3) + (corner == 1 ? 1.0 : 0.0);
  float turn = t.dice.z * 6.0 + tier;
  float a = side / sides * 6.2831853 + turn;
  float ragged = 0.78 + 0.44 * hash21(vec2(mod(side, sides) + tier * 18.0, cell.x + cell.y * 3.0));
  float wide = tall * ragged * mix(mix(0.25, 0.12, tier) * (1.0 - 0.28 * slim), 0.24 - 0.10 * tier * tier, birch) * (t.kind == 3 ? 0.45 : 1.0);
  float up = corner == 2 ? (plain ? 1.0 : mix(mix(0.56, 1.0, tier), 0.72 + 0.28 * tier, birch))
                         : mix(mix(0.08, 0.56, tier), 0.34 + 0.32 * tier, birch) - 0.05 * (ragged - 1.0);
  vec3 p = corner == 2 ? vec3(0.0, up * tall, 0.0) : vec3(cos(a) * wide, up * tall, sin(a) * wide);
  p.xz += wind(t.at.xz, t.dice.y) * up * up * tall;
  float mid = (float(v / 3) + 0.5) / sides * 6.2831853 + turn;
  vNormal = normalize(vec3(cos(mid), 0.45, sin(mid)));
  vWorld = t.at - vec3(0.0, 0.003, 0.0) + p;
  vSky = vec4(skylines(vWorld.xz, vWorld.y - t.at.y), t.sky.w);
  vKind = vec3(corner == 2 ? 1.0 : 0.35 + 0.30 * up, t.dice.z, birch);
  gl_Position = uViewProj * vec4(vWorld.x, vWorld.y * uFlip, vWorld.z, 1.0);
}
`;

export const TREE_FRAGMENT = /* glsl */ `
in vec3 vWorld;
in vec3 vNormal;
in vec4 vSky;
in vec3 vKind;
in float vFade;
out vec4 fragColor;
void main() {
  landAt(vWorld.xz);
  vec3 t = mix(here.leaf, here.bloom, smoothstep(0.2, 0.9, fract(vKind.y * 7.3)));
  vec3 albedo = mix(here.forest, t, vKind.z) * (0.62 + 0.55 * vKind.y) * vKind.x;
  albedo = mix(albedo, uSnow * 0.9, 0.55 * share(here.w, 4) * vKind.x);
  vec3 col = shade(albedo, normalize(vNormal), vSky, vWorld.xz);
  // Light comes through when the sun is behind.
  float through = pow(max(dot(normalize(vWorld - uEye), uBodyDir), 0.0), 4.0) * reached(vSky.xyz);
  fragColor = finish(withFog(col + albedo * uKeyBody * through * 0.5, vWorld));
  // Alpha says how many of a pixel's samples are covered.
  fragColor.a = vFade;
}
`;

const MODEL_IN = /* glsl */ `
layout(location = 0) in vec4 aPos;     // and how far it follows the wind, or the deer's neck
layout(location = 1) in vec4 aNormal;
layout(location = 2) in vec4 aKind;    // material, occlusion
out vec3 vWorld;
out vec3 vNormal;
out vec4 vSky;
out vec3 vKind;
out float vFade;
`;

/** Trees and boulders near the camera. */
export const NEAR_VERTEX = TREES + MODEL_IN + /* glsl */ `
layout(location = 3) in vec2 aCell;
uniform float uSize;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vWorld = vec3(0.0); vNormal = vec3(0.0, 1.0, 0.0); vSky = vec4(0.0); vKind = vec3(0.0); vFade = 0.0;
  Tree t;
  if (!tree(aCell, t)) return;
  bool rock = t.kind == 4;
  vFade = present(t);
  if (vFade <= 0.0) return;
  float a = t.dice.y * 6.2831853, c = cos(a), s = sin(a);
  mat2 turn = mat2(c, s, -s, c);
  vec3 p = aPos.xyz * uSize * t.tall;
  p.xz = turn * p.xz;
  if (!rock) {
    p.xz += wind(t.at.xz, t.dice.y) * aPos.w * t.tall;
    // Leaves and twigs never hold still.
    p.y += aPos.w * t.tall * 0.006 * sin(uTime * 4.0 + aPos.x * 30.0 + aPos.z * 23.0 + t.dice.z * 50.0);
  }
  vec3 n = aNormal.xyz;
  n.xz = turn * n.xz;
  vNormal = n;
  vWorld = t.at - vec3(0.0, rock ? t.tall * 0.12 : 0.0, 0.0) + p;
  vSky = vec4(skylines(vWorld.xz, vWorld.y - t.at.y), t.sky.w);
  vKind = vec3(aKind.x, aKind.y / 255.0 * (0.75 + 0.45 * t.dice.z), t.dice.x);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;

/** Houses, jetties, boats and deer: one draw each. They look for the shore at uPlace.x on the bank uPlace.y. */
const SHORE = VALLEY + /* glsl */ `
uniform sampler2D uHeight;
uniform sampler2D uLight;
uniform sampler2D uLowMap;
uniform mat4  uViewProj;
uniform vec3  uEye;
uniform float uTime;
uniform vec4  uPlace;      // z, bank (-1 left, 1 right), height above the water to look for, seed
${SKYLINES}
// The first ground that high, going out from the middle of the river.
vec3 shore(float z, float bank, float target) {
  float x = valleyX(z) + bank * 0.16, h = -1.0;
  for (int i = 0; i < 60; i++) {
    h = textureLod(uHeight, vec2(x, z) / ${W} + vec2(0.5, 0.0), 0.5).r;
    if (h >= target) break;
    x += bank * 0.012;
  }
  return vec3(x, h, z);
}
// Houses stand on the plot the land was made with.
vec3 plot(float z, float bank) {
  float x = valleyX(z) + bank * ${PLOT_X};
  return vec3(x, textureLod(uHeight, vec2(x, z) / ${W} + vec2(0.5, 0.0), 1.0).r - 0.002, z);
}
`;
export const PROP_VERTEX = SHORE + MODEL_IN + /* glsl */ `
uniform float uSize;
uniform float uTurn;       // away from facing straight across the river
uniform float uFlip;
uniform float uFade;       // less than 1 while one level of detail takes over from the other
uniform int   uWhat;       // 0 house, 1 jetty, 2 moored boat, 3 drifting boat, 4 deer, 5 deer without antlers, 6 across the river, 7 ice
void main() {
  vec3 at = uWhat == 0 ? plot(uPlace.x, uPlace.y) : uWhat >= 6 ? vec3(valleyX(uPlace.x) + uPlace.y, 0.0, uPlace.x) : uWhat == 3 ? vec3(valleyX(uPlace.x) + 0.06 * uPlace.y, 0.0, uPlace.x) : shore(uPlace.x, uPlace.y, uPlace.z);
  vec3 p = aPos.xyz * uSize, n = aNormal.xyz;
  if (uWhat == 4 || uWhat == 5) {
    // Down to drink, up again to listen.
    float t = uTime * 0.11 + uPlace.w * 3.0;
    float bow = smoothstep(-0.25, 0.25, sin(t)) * 1.55 + 0.05 * sin(uTime * 2.3 + uPlace.w * 9.0);
    float a = -bow * aPos.w, c = cos(a), s = sin(a);
    vec2 pivot = vec2(0.42, 0.98) * uSize / 2.18;
    if (uWhat == 5 && aKind.x > 7.5 && aKind.x < 8.5) p = vec3(pivot, 0.0);
    p.xy = pivot + mat2(c, s, -s, c) * (p.xy - pivot);
    n.xy = mat2(c, s, -s, c) * n.xy;
  }
  // Local +x, or a house's front (+z), points at the river.
  vec2 way = vec2(uWhat >= 6 ? 1.0 : -uPlace.y, 0.0);
  float c = cos(uTurn), s = sin(uTurn);
  way = mat2(c, s, -s, c) * way;
  if (uWhat == 0) way = vec2(way.y, -way.x);
  if (uWhat == 2 || uWhat == 3) {
    float roll = 0.05 * sin(uTime * 1.1 + uPlace.w * 7.0), pitch = 0.025 * sin(uTime * 0.8 + uPlace.w * 3.0);
    p.yz = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * p.yz;
    p.y += p.x * pitch + 0.0008 * sin(uTime * 0.9);
  }
  if (uWhat == 1) at.y = 0.0;
  if (uWhat == 7) at.y = 0.0015 * sin(uTime * 0.7 + uPlace.w * 20.0 + p.x * 9.0);
  if (uWhat == 2) at = vec3(at.x - uPlace.y * 0.105, 0.0, at.z + 0.030);
  mat2 turn = mat2(way.x, way.y, -way.y, way.x);
  p.xz = turn * p.xz;
  n.xz = turn * n.xz;
  vNormal = n;
  vWorld = at + p;
  vSky = vec4(skylines(vWorld.xz, vWorld.y - at.y), max(textureLod(uLight, at.xz / ${W} + vec2(0.5, 0.0), 2.0).w, 0.5));
  vFade = uFade;
  vKind = vec3(aKind.x, aKind.y / 255.0, uPlace.w);
  gl_Position = uViewProj * vec4(vWorld.x, vWorld.y * uFlip, vWorld.z, 1.0);
}
`;

export const MODEL_FRAGMENT = /* glsl */ `
in vec3 vWorld;
in vec3 vNormal;
in vec4 vSky;
in vec3 vKind;
in float vFade;
out vec4 fragColor;
void main() {
  int mat = int(vKind.x + 0.5);
  landAt(vWorld.xz);
  if (mat == 5) {
    // Firelight behind the panes.
    float flicker = 0.88 + 0.12 * noise(vec2(uTime * 2.6, vKind.z * 31.0));
    vec3 lamp = uLamp * (0.02 + uLit * mix(1.9, 2.6, uNight) * flicker) + shade(here.rockLow, normalize(vNormal), vSky, vWorld.xz) * 0.5;
    fragColor = finish(withFog(lamp, vWorld));
    return;
  }
  vec3 albedo = mat == 0 ? mix(here.forest, here.meadow, 0.25 * vKind.z) : mat == 1 ? mix(here.leaf, here.bloom, smoothstep(0.2, 0.9, fract(vKind.z * 7.3))) : mat == 2 ? uBark : mat == 3 ? uWood
              : mat == 4 ? uRoof : mat == 6 ? uFur : mat == 7 ? here.rockHigh
              : mat == 10 ? uPlume : mat == 11 ? uQuill : mat == 12 ? uLacquer : mat == 13 ? uSnow
              : mat == 15 ? uBill : mat == 14 ? texelFetch(uLands, ivec2(4, 2), 0).rgb : here.reed;
  if (mat == 7) albedo = mix(albedo, here.strata, TRAIT(BEDS, here.w) * smoothstep(0.45, 0.7, noise(vec2(vWorld.y * 42.0, 3.0))));
  if (mat == 9) albedo = mix(here.reed, uSnow, 0.55) * (0.55 + 0.6 * step(0.35, noise(vWorld.xy * vec2(90.0, 420.0))));
  if (mat == 2 || mat == 3) albedo *= 0.8 + 0.4 * noise(vec2(dot(vWorld.xz, vec2(900.0, 700.0)) * 0.12, vWorld.y * 2600.0));
  vec3 n = normalize(vNormal);
  if (mat > 1 && dot(n, uEye - vWorld) < 0.0) n = -n;
  // Where it snows it lies on whatever faces up.
  if (mat < 10) albedo = mix(albedo, uSnow * 0.95, share(here.w, 4) * smoothstep(0.35, 0.75, n.y) * (mat == 6 ? 0.0 : 0.9));
  float leafy = mat < 2 ? 1.0 : 0.0;
  vec3 col = shade(albedo, n, vec4(vSky.xyz, vSky.w * vKind.y), vWorld.xz) * mix(1.0, vKind.y, 0.75);
  vec3 away = normalize(vWorld - uEye);
  float through = pow(max(dot(away, uBodyDir), 0.0), 3.0) * reached(vSky.xyz);
  col += leafy * albedo * uKeyBody * (through * 0.9 + max(dot(-n, uBodyDir), 0.0) * reached(vSky.xyz) * 0.22) * vKind.y;
  // Backlit edges of fur and wood.
  col += (1.0 - leafy) * uKeyBody * through * pow(1.0 - max(dot(n, -away), 0.0), 3.0) * 0.35;
  fragColor = finish(withFog(col, vWorld));
  fragColor.a = vFade;
}
`;

/** Smoke from a house's chimney, a dozen puffs on their way up. */
export const SMOKE_VERTEX = SHORE + /* glsl */ `
uniform mat3 uBasis;
uniform float uSize;
out vec3 vWorld;
out vec3 vPuff;            // across, up
out float vFade;
void main() {
  float i = float(gl_InstanceID), t = fract(uTime * 0.045 + i / 14.0);
  vec3 at = plot(uPlace.x, uPlace.y);
  at += vec3(-uPlace.y * -0.13 * uSize, 0.88 * uSize, 0.27 * uSize * uPlace.y);
  float seed = fract(sin(i * 91.7) * 437.5);
  at += vec3(0.055 * t * t + 0.006 * sin(t * 9.0 + uTime * 0.3 + seed * 6.0) * t, 0.13 * pow(t, 0.8), 0.026 * t * t);
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  float size = 0.0035 + 0.026 * t;
  vWorld = at + (uBasis[0] * c.x + uBasis[1] * c.y) * size;
  vPuff = vec3(c, seed + t * 0.5);
  vFade = smoothstep(0.0, 0.08, t) * pow(1.0 - t, 1.6);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;
export const SMOKE_FRAGMENT = /* glsl */ `
in vec3 vWorld;
in vec3 vPuff;
in float vFade;
out vec4 fragColor;
void main() {
  float soft = saturate(1.0 - dot(vPuff.xy, vPuff.xy));
  float a = soft * smoothstep(0.15, 0.7, noise(vPuff.xy * 1.8 + vPuff.z * 30.0)) * vFade * 0.55;
  vec3 col = mix(uHorizon, uZenith, 0.3) * 0.9 + uKeyHigh * 0.22 + uKeyLow * 0.30;
  fragColor = vec4(finish(withFog(col, vWorld)).rgb, a);
}
`;

/** Grass on the banks near the camera, flowers in it, and reeds where they meet the water. Five blades an instance. */
export const GRASS_VERTEX = LANDS_GLSL + /* glsl */ `
uniform sampler2D uHeight;
uniform sampler2D uLight;
uniform sampler2D uLowMap;
uniform mat4  uViewProj;
uniform vec3  uEye;
uniform float uTime;
layout(location = 0) in vec2 aBlock;
uniform vec2  uTuft;       // how many along a block, and how far apart
uniform float uReach;
out vec3 vWorld;
out vec4 vBlade;           // up the blade, openness, tint, and whether it is a flower
out vec3 vLine;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vWorld = vec3(0.0); vBlade = vec4(0.0); vLine = vec3(0.0);
  int side = int(uTuft.x), at = gl_InstanceID % (side * side);
  vec2 cell = aBlock + vec2(at % side, at / side) * uTuft.y;
  vec2 id = floor(cell / uTuft.y + 0.5);
  float blade = float(gl_VertexID / 3);
  // Two blades of a tuft go on to the end of the meadow, a little broader; the
  // others stop half-way. Each in its own place, so no edge shows.
  float away = distance(vec3(cell.x, 0.0, cell.y), uEye);
  float own = (blade < 2.0 ? uReach : uReach * 0.5) * (0.62 + 0.38 * hash21(id + blade * 3.7));
  float keep = 1.0 - smoothstep(own * 0.62, own, away);
  if (keep <= 0.0) return;
  int corner = gl_VertexID % 3;
  vec2 r = hash22(id + blade * 17.0);
  vec2 xz = cell + (r - 0.5) * uTuft.y * 1.8;
  vec2 uv = xz / ${W} + vec2(0.5, 0.0);
  float h = textureLod(uHeight, uv, 0.3).r;
  if (h < -0.008 || h > 0.45) return;
  vec4 s = textureLod(uLight, uv, 1.0);
  vec2 n = s.xy * 2.0 - 1.0;
  if (dot(n, n) > 0.45) return;
  float reed = (1.0 - smoothstep(0.004, 0.022, h)) * smoothstep(0.42, 0.62, noise(xz * 6.0));
  float meadow = smoothstep(0.006, 0.02, h) * smoothstep(0.30, 0.62, noise(xz * 11.0 + 7.0));
  float tall = max(0.030 * reed, 0.015 * meadow) * (0.55 + 0.9 * r.x) * keep * TRAIT(GRASS, whereAt(xz));
  if (tall < 0.002) return;
  float a = r.y * TAU;
  vec3 p = corner == 2 ? vec3(cos(a) * 0.25 * tall, tall, sin(a) * 0.25 * tall)
                       : vec3(-sin(a), 0.0, cos(a)) * (corner == 0 ? 1.0 : -1.0) * (0.0007 + 0.018 * tall) * (0.7 + 0.6 * r.y) * (1.0 + smoothstep(0.6, 2.0, away));
  if (corner == 2) {
    float gust = noise(xz * 2.4 - uTime * vec2(0.55, 0.26));
    p.xz += tall * vec2(0.9, 0.42) * (0.10 + 0.95 * gust * gust + 0.10 * sin(uTime * 3.1 + r.x * 30.0));
    p.y *= 1.0 - 0.25 * gust;
  }
  vWorld = vec3(xz.x, max(h, -0.004), xz.y) + p;
  bool flower = blade < 1.0 && reed < 0.1 && hash21(id + 5.0) > 0.90;
  if (flower) vWorld += corner == 2 ? vec3(0.0) : vec3(0.0, tall * 0.80, 0.0) + vec3(-sin(a), 0.0, cos(a)) * (corner == 0 ? 0.0016 : -0.0016);
  vBlade = vec4(corner == 2 ? 1.0 : 0.0, s.w, r.x + reed * 2.0, flower ? 1.0 : 0.0);
  vLine = vec3(s.z, textureLod(uLowMap, uv, 1.0).rg);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;

export const GRASS_FRAGMENT = /* glsl */ `
uniform vec3 uInk;
in vec3 vWorld;
in vec4 vBlade;
in vec3 vLine;
out vec4 fragColor;
void main() {
  landAt(vWorld.xz);
  float reed = step(1.5, vBlade.z), tint = fract(vBlade.z);
  vec3 tip = mix(mix(here.meadow, here.reed, 0.35 * tint), mix(here.meadow, here.reed, 0.25 + 0.75 * tint), reed);
  vec3 albedo = mix(here.forest * 0.75, tip * 1.15, vBlade.x) * (0.55 + 0.65 * tint) * (1.0 - 0.35 * uNight);
  if (vBlade.w > 0.5) albedo = tint < 0.5 ? mix(mix(uInk, uSnow, 0.35), here.bloom, share(here.w, 1) + share(here.w, 3)) : tint < 0.8 ? uSnow : uLamp;
  vec3 col = shade(albedo, vec3(0.0, 1.0, 0.0), vec4(vLine, vBlade.y * (0.35 + 0.65 * vBlade.x)), vWorld.xz);
  float through = pow(max(dot(normalize(vWorld - uEye), uBodyDir), 0.0), 3.0) * reached(vLine);
  col += albedo * uKeyBody * through * vBlade.x * 0.9;
  fragColor = finish(withFog(col, vWorld));
}
`;

/** Scarves of mist that lie along the river; the camera goes through them. */
export const MIST_VERTEX = VALLEY + /* glsl */ `
uniform mat4  uViewProj;
uniform mat3  uBasis;
uniform vec3  uEye;
uniform float uTime;
out vec3 vWorld;
out vec3 vScarf;           // across, up, seed
float rnd(float x) { return fract(sin(x * 91.17) * 4375.85); }
void main() {
  const float REACH = 9.0;
  float i = float(gl_InstanceID);
  float seed = rnd(i + 1.0);
  float z = uEye.z + 0.2 + mod(i * REACH / 26.0 + seed * 0.3 - uEye.z - uTime * 0.012, REACH);
  // Far ones first, so near ones lie over them.
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  float size = 0.55 + 0.75 * rnd(i + 9.0);
  vec3 at = vec3(valleyX(z) + (rnd(i + 5.0) - 0.5) * 2.4 + 0.15 * sin(uTime * 0.05 + seed * 20.0),
                 0.055 + 0.07 * rnd(i + 7.0), z);
  vWorld = at + vec3(uBasis[0].x, 0.0, uBasis[0].z) * c.x * size + vec3(0.0, c.y * size * 0.13, 0.0);
  vScarf = vec3(c, seed);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;

export const MIST_FRAGMENT = /* glsl */ `
in vec3 vWorld;
in vec3 vScarf;
out vec4 fragColor;
void main() {
  float dist = distance(vWorld, uEye);
  vec2 p = vScarf.xy;
  float soft = saturate(1.0 - dot(p, p));
  float wisp = fbm(vec2(p.x * 2.2 + vScarf.z * 40.0 + uTime * 0.035, p.y * 1.3 - uTime * 0.02 + vScarf.z * 9.0), 4);
  float a = soft * soft * smoothstep(0.0, 0.05, vWorld.y) * smoothstep(0.28, 0.72, wisp) * smoothstep(0.15, 0.9, dist) * (1.0 - smoothstep(6.0, 9.0, dist));
  vec3 dir = normalize(vWorld - uEye);
  vec3 col = skyColor(normalize(vec3(dir.x, 0.03, dir.z))) * 1.05 + uKeyHigh * 0.10 + uKeyLow * (0.05 + 0.30 * pow(max(dot(dir, uBodyDir), 0.0), 6.0));
  fragColor = vec4(finish(col).rgb, a * mix(0.34, 0.16, uDay) * (1.0 - smoothstep(0.5, 1.2, uEye.y)));
}
`;

/** What hangs in the air: fireflies by night, seeds and pollen by day. */
export const MOTE_VERTEX = /* glsl */ `
uniform mat4  uViewProj;
uniform vec3  uEye;
uniform vec2  uResolution;
uniform float uTime;
uniform float uNight;
out float vGlow;
void main() {
  const vec3 BOX = vec3(2.6, 0.26, 2.2);
  vec2 a = hash22(vec2(gl_InstanceID, 3.0)), b = hash22(vec2(gl_InstanceID, 41.0));
  vec3 p = vec3(a, b.x) * BOX;
  p += 0.05 * vec3(sin(uTime * 0.6 + b.y * 50.0), 0.6 * sin(uTime * 0.8 + a.x * 50.0), cos(uTime * 0.5 + a.y * 50.0));
  p.x += uTime * 0.03 * (1.0 - uNight);
  // The box goes with the camera, but what is in it stays where it is.
  vec3 corner = uEye + vec3(-0.5 * BOX.x, 0.0, 0.12);
  p.xz = corner.xz + mod(p.xz - corner.xz, BOX.xz);
  p.y += 0.015;
  gl_Position = uViewProj * vec4(p, 1.0);
  float pulse = smoothstep(-0.1, 0.9, sin(uTime * (0.9 + b.x) + b.y * 60.0));
  float d = gl_Position.w;
  vGlow = mix(0.5, pulse, uNight) * smoothstep(0.1, 0.35, d) * (1.0 - smoothstep(1.4, 2.2, d));
  gl_PointSize = clamp(mix(0.0040, 0.0120, uNight) * uResolution.y / max(d, 0.1), 1.5, 26.0);
}
`;

export const MOTE_FRAGMENT = /* glsl */ `
in float vGlow;
out vec4 fragColor;
void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  float core = smoothstep(0.34, 0.10, r), halo = pow(saturate(1.0 - r), 2.5) * 0.45;
  vec3 seed = uSnow * (uHorizon * 0.9 + uKeyHigh * 0.30 + uKeyLow * 0.4) * uExposure;
  vec3 fly = mix(uLamp, uSnow, 0.25 * core) * 2.6;
  fragColor = vec4(mix(seed, fly, uNight), mix(core * 0.7 + halo * 0.2, core + halo * 0.6, uNight) * vGlow);
}
`;

/**
 * Where an eagle is. Each has a course over the river, and climbs in good time
 * over whatever stands under it: the land from the height map, and the arch or
 * the gate that is next across the water.
 */
export const BIRD_COURSE = /* glsl */ `
uniform sampler2D uHeight;
uniform float uZ;          // where the cruise has got to
uniform vec2  uGate;       // what stands across the river: where, how high
const float CRUISE = 0.13;
vec3 course(float t, float dt, float i, float flock, float seed) {
  float s = t + dt, on = uZ + CRUISE * dt;
  if (flock > 0.5) {
    // Round and round on the warm air over the valley.
    float far = 2.0 - flock;
    float a = s * mix(0.16, 0.11, far) + seed * 6.3, z = on + mix(3.0, 5.4, far) + 0.9 * sin(a);
    return vec3(valleyX(z) + mix(0.34, -0.30, far) + mix(0.46, 0.55, far) * cos(a), mix(0.80, 1.05, far) + mix(0.16, 0.6, far) * seed + 0.05 * sin(s * 0.11), z);
  }
  // The second keeps behind and to the side of the first, at a distance that changes.
  float z = on + 1.55 + 0.55 * sin(s * 0.083) + i * (0.30 + 0.16 * sin(s * 0.17));
  return vec3(valleyX(z) + 0.02 + 0.20 * sin(s * 0.117) + i * (0.22 + 0.06 * sin(s * 0.23)),
              0.37 + 0.09 * sin(s * 0.19) + i * 0.07 + 0.02 * sin(s * 0.7 + seed * 17.0), z);
}
/** The highest thing within a wing and a bit of here. */
float below(vec2 p) {
  // Up to the gate and down behind it in one long arc.
  float top = uGate.y * (1.0 - smoothstep(0.35, 2.9, abs(p.y - uGate.x)));
  for (int k = 0; k < 11; k++) {
    float r = 0.34 * sqrt(float(k) / 10.0), a = float(k) * 2.39996;
    top = max(top, textureLod(uHeight, (p + r * vec2(cos(a), sin(a))) / ${W} + vec2(0.5, 0.0), 2.0).r);
  }
  return top;
}
vec3 flight(float t, float dt, float i, float flock, float seed) {
  vec3 c = course(t, dt, i, flock, seed);
  float y = 0.0;
  for (int k = -3; k <= 3; k++) {
    vec3 q = course(t, dt + float(k) * 0.55, i, flock, seed);
    y += max(q.y, below(q.xz) + 0.16);
  }
  return vec3(c.x, y / 7.0, c.z);
}
`;

/**
 * Eagles: two ahead over the river, a pair circling by the slopes and a few
 * turning far off against the peaks. The model has its wings out flat; they are bent
 * here, at the shoulder and the wrist.
 */
export const BIRD_VERTEX = VALLEY + MODEL_IN + BIRD_COURSE + /* glsl */ `
layout(location = 3) in vec2 aCell;    // which one, and 0 ahead, 1 far off, 2 by the slopes
uniform mat4  uViewProj;
uniform float uTime;
uniform float uSize;
void main() {
  float i = aCell.x, flock = aCell.y;
  // Evenly apart round the circle, whichever one it is.
  float seed = fract(i * 0.618 + flock * 0.37 + 0.13);
  float t = uTime;
  vec3 c = flight(t, 0.0, i, flock, seed), ahead = flight(t, 0.35, i, flock, seed), later = course(t, 0.9, i, flock, seed);
  vec3 dir = ahead - c;
  // Over the river they face ahead, whatever they do from side to side.
  if (flock < 0.5) dir.z += 0.055;
  dir = normalize(vec3(dir.x, dir.y * 0.7, dir.z));
  vec3 side = normalize(vec3(dir.z, 0.0, -dir.x));
  // Lean into the turn.
  float bank = clamp(dot(later - ahead - (ahead - c) * 1.57, side) * 14.0, -0.6, 0.6);
  vec3 up = normalize(cross(dir, side) + side * bank);
  side = normalize(cross(up, dir));
  // Mostly they hang on the air; over the river a few slow strokes come more often.
  float beat = smoothstep(0.0, 0.25, sin(t * (flock < 0.5 ? 0.42 : 0.21) + seed * 6.0) - (flock < 0.5 ? 0.15 : 0.75));
  float phase = t * 5.0 + seed * 9.0;
  // Down slowly, up quickly, the hand a little behind the arm and folded on the way up.
  float stroke = sin(phase + 0.35 * sin(phase));
  float arm = mix(0.11, 0.08 + 0.50 * stroke, beat);
  float hand = mix(0.09, 0.42 * sin(phase - 1.05) - 0.10, beat);
  float fold = beat * max(cos(phase), 0.0) * 0.55;

  const float ROOT = 0.07, WRIST = 0.46;
  vec3 p = aPos.xyz * uSize, n = aNormal.xyz;
  float s = sign(p.z), far = abs(p.z);
  if (far > ROOT) {
    // Wings meet the air leading edge up.
    p.y += (p.x - 0.10) * 0.17 * smoothstep(ROOT, 0.2, far);
    float inner = min(far, WRIST) - ROOT, outer = max(far - WRIST, 0.0);
    float a1 = arm, a2 = arm + hand;
    float a = far > WRIST ? a2 : a1;
    p.y = p.y * cos(a) + sin(a1) * inner + sin(a2) * outer;
    p.z = s * (ROOT + cos(a1) * inner + cos(a2) * outer * (1.0 - 0.45 * fold)) - s * aPos.y * uSize * sin(a);
    p.x -= outer * fold * 0.9 - inner * fold * 0.15;
    n = vec3(n.x, n.y * cos(a) + n.z * s * sin(a), n.z * cos(a) - s * n.y * sin(a));
  }
  // The body rises as the wings come down.
  p.y -= beat * 0.045 * stroke;
  float size = (flock < 0.5 ? 0.082 : 0.090) * (0.92 + 0.16 * seed);
  vWorld = c + (dir * p.x + up * p.y + side * p.z) * size;
  vNormal = dir * n.x + up * n.y + side * n.z;
  vSky = vec4(0.0, 0.0, 0.0, 1.0);
  vFade = 1.0;
  vKind = vec3(aKind.x, aKind.y / 255.0, seed);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;

/** Whatever falls through the air here: leaves, petals, dust or snow. */
export const FLAKE_VERTEX = /* glsl */ `
uniform mat4  uViewProj;
uniform vec3  uEye;
uniform vec2  uResolution;
uniform float uTime;
uniform vec3  uFall;       // how fast, how big, how much it tumbles
out vec4 vFlake;           // turn, flatness, which of the two colours, strength
void main() {
  const vec3 BOX = vec3(2.8, 1.1, 2.4);
  vec2 a = hash22(vec2(gl_InstanceID, 5.0)), b = hash22(vec2(gl_InstanceID, 77.0));
  vec3 p = vec3(a, b.x) * BOX;
  float t = uTime * (0.7 + 0.6 * b.y);
  p += vec3(uTime * 0.045, -t * uFall.x, uTime * 0.016);
  p += uFall.z * 0.035 * vec3(sin(t * 1.3 + b.y * 50.0), 0.4 * sin(t * 2.1 + a.x * 50.0), cos(t * 1.1 + a.y * 50.0));
  vec3 corner = vec3(uEye.x - 0.5 * BOX.x, 0.0, uEye.z + 0.10);
  p.xz = corner.xz + mod(p.xz - corner.xz, BOX.xz);
  p.y = mod(p.y, BOX.y);
  gl_Position = uViewProj * vec4(p, 1.0);
  float d = gl_Position.w;
  float px = uFall.y * (0.0030 + 0.0022 * a.y) * uResolution.y / max(d, 0.1);
  vFlake = vec4(t * (1.0 + 2.0 * b.x) * uFall.z + a.x * 6.3, mix(1.0, 0.30 + 0.70 * abs(sin(t * 1.9 + b.x * 30.0)), uFall.z), a.y,
                smoothstep(0.10, 0.35, d) * (1.0 - smoothstep(1.6, 2.4, d)) * min(1.0, px / 1.5) * smoothstep(0.0, 0.03, p.y));
  gl_PointSize = clamp(px, 1.5, 22.0);
}
`;
export const FLAKE_FRAGMENT = /* glsl */ `
uniform vec3 uFlakeA;
uniform vec3 uFlakeB;
uniform vec3 uFall;
in vec4 vFlake;
out vec4 fragColor;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float c = cos(vFlake.x), s = sin(vFlake.x);
  q = mat2(c, s, -s, c) * q;
  q.y /= vFlake.y * mix(1.0, 0.62, uFall.z);
  float a = smoothstep(1.0, mix(0.1, 0.75, uFall.z), dot(q, q)) * vFlake.w;
  vec3 light = mix(uHorizon, uZenith, 0.4) + uKeyHigh * 0.28 + uKeyLow * 0.32;
  fragColor = vec4(mix(uFlakeA, uFlakeB, vFlake.z) * light * uExposure, a * 0.9);
}
`;
