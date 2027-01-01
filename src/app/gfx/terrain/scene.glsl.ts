/**
 * GLSL for what the camera sees: light and air, sky, land, water, the clouds the
 * climb goes through, and the planet. All of it is linear light; post.ts turns
 * that into a picture.
 */
import { LANDS_COLOUR } from './lands';
import { W } from './terrain.glsl';

/** Shared by everything in the scene, so light, haze, sky and reflections agree. */
export const SCENE_COMMON = LANDS_COLOUR + /* glsl */ `
uniform vec3  uEye;
uniform float uTime;
uniform float uNight;      // stars, moonlight
uniform float uDay;
uniform float uLit;        // how far the lamps are on
uniform float uMist;
uniform float uMoon;       // how far the moon is out
uniform vec3  uMoonDir;
uniform float uExposure;
uniform vec3  uBodyDir;    // the sun, or at night the moon
uniform vec3  uKeyBody;
uniform float uBodyLine;   // its height, as the skylines are stored
uniform vec3  uBodyWay;    // which of the three skylines it goes by
uniform vec3  uFillDir;    // afterglow, from behind the camera
uniform vec3  uKeyFill;
uniform vec3  uKeyHigh;    // what reaches things up in the air: from high up,
uniform vec3  uKeyLow;     // and from low down
uniform vec2  uGlowWay;    // the bearing of the sun, up or not
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform vec3 uWarm;
uniform vec3 uAir;
uniform vec3 uSnow;
uniform vec3 uBark;
uniform vec3 uWood;
uniform vec3 uRoof;
uniform vec3 uFur;
uniform vec3 uPlume;
uniform vec3 uQuill;
uniform vec3 uBill;
uniform vec3 uLacquer;
uniform vec3 uLamp;
uniform vec3 uAurora;

// The sky by itself: also the colour distance fades to.
vec3 skyColor(vec3 dir) {
  float up = max(dir.y, 0.0);
  float toLow = max(dot(normalize(dir.xz + 1e-5), uGlowWay), 0.0);
  vec3 col = mix(uHorizon, uZenith, 1.0 - exp(-up * mix(4.6, 3.4, uDay)));
  float band = exp(-up * mix(5.0, 7.5, uNight));
  col = mix(col, uGlow, band * (0.06 + 0.74 * toLow * toLow * toLow * (1.0 - 0.8 * uDay)) * (1.0 - 0.75 * uNight));
  // Air lights up round the sun, and round the moon.
  float mu = max(dot(dir, uBodyDir), 0.0);
  return col + uKeyBody * (0.060 * pow(mu, 10.0) + 0.16 * pow(mu, 90.0) + 0.45 * pow(mu, 900.0));
}

/**
 * Cloud: long thin streaks at dusk and by night, heaped ones by day, shaded by
 * looking a little way toward the light for more cloud. Returns how much there is.
 */
float addCloud(inout vec3 col, vec3 dir) {
  float there = smoothstep(0.015, 0.11, dir.y);
  if (there <= 0.0) return 0.0;
  vec2 p = dir.xz / (dir.y + 0.11);
  float mu = max(dot(dir, uBodyDir), 0.0);
  vec3 sky = mix(uHorizon, uZenith, 0.35);
  float cover = 0.0;
  if (uDay > 0.01) {
    // A flatter dome than the streaks', so heaps stay heaps overhead.
    vec2 q = dir.xz / (dir.y * 0.75 + 0.20) * 1.25 + vec2(uTime * 0.010, uTime * 0.004);
    float d = fbm(q + 0.30 * noise(q * 2.3), 6);
    float a = smoothstep(0.515, 0.625, d) * uDay;
    if (a > 0.0) {
      float toward = fbm(q + 0.30 * noise(q * 2.3) + vec2(0.10, -0.16), 4);
      float shade = saturate(0.62 + (d - toward) * 3.6 - 0.9 * max(d - 0.68, 0.0));
      vec3 lit = uKeyHigh * 0.44 + uKeyLow * (0.16 + 0.5 * pow(mu, 6.0)) + sky * 0.45;
      col = mix(col, mix(sky * 0.92 + uKeyHigh * 0.045, lit, shade), a * there * 0.95);
      cover = a * there;
    }
  }
  float streak = smoothstep(0.50, 0.80, fbm(vec2(p.x * 0.50 + uTime * 0.005, p.y * 1.7), 4))
               * there * (1.0 - smoothstep(0.20, 0.55, dir.y)) * (1.0 - uDay);
  if (streak > 0.0) {
    vec3 lit = sky * 1.15 + uGlow * (0.20 + 0.50 * mu) + uKeyLow * (0.05 + 0.40 * pow(mu, 5.0)) + uKeyHigh * 0.10;
    col = mix(col, lit, streak * mix(0.62, 0.50, uNight));
  }
  return max(cover, streak);
}

vec3 withFog(vec3 col, vec3 world) {
  vec3 ray = world - uEye;
  float dist = length(ray);
  vec3 dir = ray / dist;
  // Distance haze, plus a mist that lies in the valleys.
  float haze = 1.0 - exp(-pow(dist * mix(0.060, 0.050, uDay), 1.9));
  float low = exp(-max(world.y, 0.0) * 3.2) * smoothstep(1.2, 7.0, dist);
  float drift = 0.65 + 0.7 * noise(world.xz * 0.55 + vec2(uTime * 0.035, uTime * 0.012));
  float mist = saturate(low * drift * mix(0.40, 0.25, uDay)) / (1.0 + 0.5 * max(uEye.y - 1.0, 0.0));
  // The land is only so wide and so long: its edges are always in cloud.
  float edge = smoothstep(7.5, 11.6, max(abs(world.x), (world.z - uEye.z) * 0.96));
  haze = max(haze, edge);
  vec3 air = skyColor(normalize(vec3(dir.x, max(dir.y, 0.0) * 0.5 + 0.015, dir.z)));
  // Out there it has to be the very colour of the sky behind it, or the last
  // range shows as a cut-out.
  if (edge > 0.0) {
    vec3 behind = skyColor(dir);
    addCloud(behind, dir);
    air = mix(air, behind, edge);
  }
  return mix(col, air, saturate(haze + mist * (1.0 - haze)));
}

// Shadows of clouds on their way across the land.
float cloudShade(vec2 xz) {
  return mix(0.34, 1.0, smoothstep(0.30, 0.56, noise(xz * 0.46 - uTime * vec2(0.060, 0.028))));
}

// Is a light at height line above the skyline stored for this point?
float above(float line, float skyline) { return smoothstep(-0.030, 0.045, line - skyline); }

// Does the sun, or the moon, reach a point with these three skylines?
float reached(vec3 skylines) { return above(uBodyLine, dot(skylines, uBodyWay)); }

/** Sun or moon, afterglow and sky on a matt surface. sky holds the three skylines and the openness. */
vec3 shade(vec3 albedo, vec3 n, vec4 sky, vec2 xz) {
  float cloud = cloudShade(xz);
  vec3 light = uKeyBody * max(dot(n, uBodyDir), 0.0) * reached(sky.xyz) * mix(1.0, cloud, 0.5 + 0.5 * uDay);
  light += uKeyFill * max(dot(n, uFillDir), 0.0);
  light += mix(uHorizon, uZenith, 0.45 + 0.30 * n.y) * sky.w * (0.62 + 0.38 * n.y) * 0.95;
  // Light the sunny ground throws back up.
  light += uKeyHigh * here.rockHigh * 0.10 * sky.w * (0.5 - 0.5 * n.y);
  return albedo * light;
}

// Each star is a soft dot no smaller than a pixel: one that is would flicker as the camera moves.
vec3 starLayer(vec2 p, float rare, float size) {
  float px = length(fwidth(p)) * 0.55;
  vec2 cell = floor(p);
  float pick = hash21(cell);
  if (pick < rare) return vec3(0.0);
  float m = (pick - rare) / (1.0 - rare);
  float r = size * (0.45 + 0.55 * m * m * m), wide = max(r, px);
  float d = length(fract(p) - hash22(cell + 7.0) * 0.5 - 0.25);
  float tint = hash21(cell + 31.0);
  vec3 hue = mix(mix(uSnow, uWarm, 0.45), mix(uSnow, uAir, 0.40), smoothstep(0.25, 0.60, tint));
  float twinkle = 1.0 - 0.30 * m * (0.5 + 0.5 * sin(uTime * (0.5 + tint) + pick * 900.0));
  return hue * exp(-d * d / (wide * wide)) * (r * r) / (wide * wide) * (0.20 + 2.0 * m * m * m * m * m) * twinkle;
}
vec3 stars(vec3 dir, float faint) {
  vec2 p = dir.xy / (0.4 + abs(dir.z));
  return starLayer(p * 17.0, 0.72, 0.030) * 1.3 + starLayer(p * 44.0 + 5.0, 0.74, 0.050) * 0.50 * faint;
}

vec4 finish(vec3 col) { return vec4(min(col * uExposure, 60.0), 1.0); }
`;

/** Where forest stands, 0 to 1: gentle lower slopes, in clumps, clear of the water and of the houses. */
export const FOREST = /* glsl */ `
uniform vec4 uHomes;       // the two nearest houses: z and which bank, twice
float clearing(vec2 xz, float middle) {
  float open = 1.0;
  for (int i = 0; i < 2; i++) {
    vec2 home = i == 0 ? uHomes.xy : uHomes.zw;
    float across = (xz.x - middle) * home.y;
    open = min(open, max(smoothstep(0.10, 0.17, abs(xz.y - home.x + 0.03)), smoothstep(0.72, 0.90, across) + step(across, 0.0)));
  }
  return saturate(open);
}
float forest(vec3 w, float slope, float green) {
  float clump = noise(w.xz * 3.1) * 0.65 + noise(w.xz * 9.0) * 0.35;
  return (1.0 - smoothstep(0.50, 1.00, w.y - max(green, 0.0) * 0.7 + 0.6 * (clump - 0.5))) * smoothstep(0.55, 0.76, slope)
       * smoothstep(0.012, 0.040, w.y) * smoothstep(0.26, 0.46, clump);
}
`;

/**
 * The mesh is a plain grid whose points stand still in the world. It follows
 * the camera in whole steps, so a vertex only ever takes its neighbour's place;
 * if the points slid with the camera, every ridge would wobble.
 */
/**
 * The ground, a block at a time. Toward the end of a level's reach every other
 * vertex slides onto its neighbour, so that the next, coarser level starts as
 * exactly the same surface: no cracks between the two, and nothing to notice.
 */
export const LAND_VERTEX = /* glsl */ `
layout(location = 0) in vec2 aBlock;
uniform sampler2D uHeight;
uniform mat4  uViewProj;
uniform vec3  uEye;
uniform vec4  uLevel;      // squares along a block, their size, and where the sliding starts and ends
uniform float uFlip;       // -1 to mirror in the lake
out vec3 vWorld;
void main() {
  int side = int(uLevel.x) + 1;
  vec2 c = vec2(gl_VertexID % side, gl_VertexID / side);
  vec2 xz = aBlock + c * uLevel.y;
  float slide = saturate((distance(vec3(xz.x, 0.0, xz.y), uEye) - uLevel.z) / (uLevel.w - uLevel.z));
  xz -= mod(c, 2.0) * slide * uLevel.y;
  float lod = clamp(log2(distance(xz, uEye.xz) * 0.16), -0.3, 1.5) + 0.3;
  float h = textureLod(uHeight, xz / ${W} + vec2(0.5, 0.0), lod).r;
  vWorld = vec3(xz.x, h, xz.y);
  gl_Position = uViewProj * vec4(xz.x, h * uFlip, xz.y, 1.0);
}
`;

export const LAND_FRAGMENT = FOREST + /* glsl */ `
uniform sampler2D uLight;
uniform sampler2D uLowMap;
uniform sampler2D uHeight;
uniform float uFlip;
uniform vec3  uInk;
uniform float uMap;        // 0 in flight, 1 seen from above: the survey lines come in
in vec3 vWorld;
out vec4 fragColor;
void main() {
  // A little of the lake bed stays in the mirror, so ripples at the shore
  // find land there and not a gap.
  if (uFlip < 0.0 && vWorld.y < -0.025) discard;
  landAt(vWorld.xz);
  vec2 uv = vWorld.xz / ${W} + vec2(0.5, 0.0);
  float dist = length(vWorld - uEye);
  vec4 s = texture(uLight, uv, 0.4);
  vec3 n;
  n.xz = s.xy * 2.0 - 1.0;
  n.y = sqrt(max(0.02, 1.0 - dot(n.xz, n.xz)));
  float slope = n.y;

  // Close up the map runs out of detail; stones and scrub take over.
  float near = 1.0 - smoothstep(1.0, 3.8, dist);
  // Three turned octaves: one alone shows its square lattice from above.
  vec2 g = ROT * vWorld.xz * 9.0;
  float grain = 0.42 * noise(g);
  g = ROT * g * 2.3 + 11.0;
  grain += 0.33 * noise(g);
  g = ROT * g * 2.3 + 5.0;
  grain += 0.25 * noise(g);
  grain = 0.5 + (grain - 0.5) * 1.25;
  if (near > 0.0) {
    vec3 stones = noised(vWorld.xz * 37.0 + vWorld.y * 21.0);
    vec3 scrub = noised(ROT * vWorld.xz * 95.0);
    n.xz += near * (0.13 * stones.yz + 0.11 * (scrub.yz * ROT));
    float tuft = noise(ROT * ROT * vWorld.xz * 230.0);
    grain = mix(grain, 0.30 * stones.x + 0.35 * scrub.x + 0.35 * mix(0.5, tuft, near), 0.9 * near);
    grain = 0.5 + (grain - 0.5) * (1.0 + 0.7 * near);
  }
  n = normalize(n);

  // Rock: beds that tilt across the range, paler where they weather out.
  float tilt = TRAIT(TILT, here.w), bold = TRAIT(BEDS, here.w);
  float bed = vWorld.y * mix(13.0, 5.0, tilt) + (vWorld.x * 1.6 - vWorld.z * 0.9 + 3.0 * noise(vWorld.xz * 0.9)) * (0.12 + 0.88 * tilt);
  float beds = mix(noise(vec2(bed, 3.0)), noise(vec2(bed * 3.7, 9.0)), 0.4);
  vec3 rock = mix(here.rockLow, here.rockHigh, 0.24 + 0.34 * beds + 0.34 * (grain - 0.5) * (0.4 + 0.6 * slope));
  rock = mix(rock, here.strata, bold * smoothstep(0.45, 0.8, beds));
  // Scree and meadow where it eases off, forest on the lower slopes.
  float green = TRAIT(GREEN, here.w);
  float grassy = (1.0 - smoothstep(0.55, 1.05, vWorld.y - green + 0.5 * (grain - 0.5))) * smoothstep(0.50, 0.74, slope);
  float thick = TRAIT(WOOD, here.w);
  float trees = forest(vWorld, slope, green) * (0.75 + 0.5 * grain) * smoothstep(0.35, 0.9, thick);
  float dry = noise(vWorld.xz * 1.3);
  vec3 meadow = mix(mix(here.forest, here.meadow, 0.35 + 0.65 * dry), here.reed, 0.30 * smoothstep(0.55, 0.9, dry)) * (0.55 + 0.9 * grain);
  // From afar a wood is the colour of its crowns.
  vec3 crowns = mix(here.forest, mix(here.leaf, here.bloom, noise(vWorld.xz * 14.0)), 0.60 * (share(here.w, 1) + share(here.w, 3)));
  vec3 wood = mix(crowns, here.meadow, 0.18 * dry) * mix(0.62, 0.80, share(here.w, 1) + share(here.w, 3)) * (0.55 + 0.9 * grain);

  // Snow: above a ragged line, wherever it is flat enough to lie. Wind strips
  // the crests and fills the hollows, which also keeps it off edges thinner
  // than a pixel, where it would glitter with every move of the camera.
  float line = vWorld.y + 0.80 - TRAIT(SNOW, here.w) + 0.55 * (noise(vWorld.xz * 1.9) - 0.5) + 0.16 * (grain - 0.5);
  float broad = textureLod(uHeight, uv, 3.6).r;
  float proud = vWorld.y - broad;
  float snow = smoothstep(0.80, 1.30, line) * smoothstep(0.38, 0.56, slope + 0.12 * smoothstep(1.2, 2.2, line));
  snow *= 1.0 - smoothstep(0.020, 0.065, proud);

  vec3 albedo = mix(mix(rock, meadow, grassy), wood, saturate(trees));
  snow *= smoothstep(0.004, 0.030, vWorld.y);
  albedo = mix(albedo, uSnow, snow);
  // Wet sand at the waterline.
  albedo = mix(mix(here.rockLow, here.reed, 0.35) * 0.5, albedo, smoothstep(0.0, 0.022, vWorld.y + 0.008 * (grain - 0.5)));

  vec3 col = shade(albedo, n, vec4(s.z, texture(uLowMap, uv, 0.4).rg, s.w * s.w), vWorld.xz);
  // Snow crystals catch the light one at a time.
  if (snow > 0.5 && dist < 6.0) {
    float glint = step(0.994, hash21(floor(vWorld.xz * 420.0) + floor(uTime * 3.0 + vWorld.x * 7.0)));
    col += glint * snow * (uKeyHigh + uKeyLow) * 0.7 * (1.0 - dist / 6.0);
  }
  col = withFog(col, vWorld);

  // From above, the land becomes the map the rest of the page is drawn on.
  if (uMap > 0.0) {
    float level = broad * 6.0;
    float w = fwidth(level);
    float ink = 1.0 - smoothstep(0.6, 1.6, abs(fract(level - 0.5) - 0.5) / max(w, 1e-4));
    ink *= 1.0 - smoothstep(0.25, 0.6, w);
    col = mix(col, uInk * 0.8 / uExposure, ink * uMap * 0.34 * step(0.0, vWorld.y));
  }
  fragColor = finish(col);
}
`;

export const SKY_FRAGMENT = /* glsl */ `
uniform mat3 uBasis;       // right, up, forward
uniform vec2 uLens;        // tan of the half angles
uniform float uDisc;       // the body is the sun
uniform float uStars;      // the water shows only the bright ones
in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 q = (vUv * 2.0 - 1.0) * uLens;
  vec3 dir = normalize(uBasis * vec3(q, 1.0));
  vec3 col = skyColor(dir);
  vec3 over = vec3(0.0);

  if (uNight > 0.0 && dir.y > 0.0) {
    // Low down the air hides them, and round the moon its light does.
    float clear = smoothstep(0.03, 0.35, dir.y) * uNight * (1.0 - 0.9 * uMoon * smoothstep(0.965, 0.997, dot(dir, uMoonDir)));
    // The Milky Way stands across the valley, with dust in it.
    float across = dot(dir, normalize(vec3(0.72, -0.42, 0.55)));
    float band = exp(-across * across * 12.0) * (0.45 + 0.75 * noise(vec2(across * 2.0, dot(dir, vec3(-0.45, 0.25, 0.85)) * 3.0)));
    vec2 mw = vec2(dot(dir, normalize(vec3(-0.45, 0.25, 0.85))), across) * 5.0;
    float dust = fbm(mw * vec2(1.0, 1.6) + 4.0, 5);
    float milk = band * smoothstep(0.25, 0.75, dust);
    over += stars(dir, uStars) * clear * (0.35 + 0.65 * uStars);
    over += milk * clear * mix(uZenith, uHorizon, 0.45) * 0.55 + milk * milk * clear * mix(uHorizon, uGlow, 0.25) * 0.40;

    // Aurora, some nights more than others: a curtain hung along a wandering line.
    float show = smoothstep(-0.5, 0.9, sin(uTime * 0.021 - 0.4));
    float x = dir.x / (abs(dir.z) + 0.55);
    float foot = 0.17 + 0.07 * sin(x * 2.6 + uTime * 0.05) + 0.10 * (noise(vec2(x * 2.3, uTime * 0.035)) - 0.5);
    float h = dir.y - foot;
    if (show > 0.0 && h > -0.03 && h < 0.5) {
      float fold = noise(vec2(x * 5.0 + 1.6 * noise(vec2(x * 3.0, uTime * 0.06)), uTime * 0.07));
      float rays = 0.55 + 0.45 * noise(vec2(x * 62.0, uTime * 0.30));
      float curtain = smoothstep(-0.03, 0.03, h) * exp(-max(h, 0.0) * mix(13.0, 6.5, fold)) * fold * fold * rays;
      over += mix(uAurora, uGlow * 8.0, smoothstep(0.02, 0.26, h)) * curtain * show * uNight * 0.105;
    }

    // Now and then one falls.
    float beat = uTime / 13.0;
    float n = floor(beat), t = fract(beat) * 13.0;
    if (t < 0.9) {
      vec2 from = vec2(hash21(vec2(n, 3.0)) * 1.4 - 0.5, 0.35 + 0.30 * hash21(vec2(n, 8.0)));
      vec2 way = normalize(vec2(hash21(vec2(n, 5.0)) < 0.5 ? -1.0 : 1.0, -0.38));
      vec2 p = vec2(dir.x, dir.y) / max(dir.z, 0.2) - from - way * t * 0.75;
      float along = -dot(p, way);
      float off = abs(dot(p, vec2(-way.y, way.x)));
      over += smoothstep(0.0022, 0.0, off) * step(0.0, along) * exp(-along * 16.0) * sin(t / 0.9 * PI) * uSnow * 1.3 * uNight;
    }
  }

  // The sun's disc.
  float off = length(dir - uBodyDir);
  over += uKeyBody * uDisc * 9.0 * smoothstep(0.0235, 0.0195, off);
  // The moon with its seas, lit from the side the sun went down on.
  if (uMoon > 0.0 && length(dir - uMoonDir) < 0.03) {
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir));
    vec2 m = vec2(dot(dir, right), dot(dir, cross(uMoonDir, right))) / 0.027;
    float r = dot(m, m);
    if (r < 1.0) {
      vec3 n = vec3(m, sqrt(1.0 - r));
      float sea = smoothstep(0.36, 0.66, fbm(m * 1.7 + 8.3, 4));
      float crater = noise(m * 9.0) * 0.25;
      float lit = smoothstep(-0.05, 0.35, dot(n, normalize(vec3(-0.55, 0.25, 0.62))));
      vec3 face = mix(uSnow, uAir, 0.08) * (1.05 - 0.52 * sea - crater) * lit;
      float rim = smoothstep(1.0, 0.90, r) * uMoon;
      col = mix(col, face * 1.0 / uExposure + col * 0.35, rim);
      over *= 1.0 - rim;
    }
  }

  vec3 clouded = col + over;
  addCloud(clouded, dir);
  fragColor = finish(clouded);
}
`;

export const WATER_VERTEX = /* glsl */ `
uniform mat4 uViewProj;
uniform vec3 uEye;
out vec3 vWorld;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vWorld = vec3(c.x * 12.0, 0.0, uEye.z + c.y * 13.0);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;

export const WATER_FRAGMENT = /* glsl */ `
uniform sampler2D uMirror;
uniform sampler2D uHeight;
uniform sampler2D uLowMap;
uniform vec2 uResolution;
in vec3 vWorld;
out vec4 fragColor;

// A fish comes up here and there; the rings it leaves spread and die away.
vec2 rings(vec2 p) {
  vec2 cell = floor(p * 2.6);
  vec2 sum = vec2(0.0);
  float beat = uTime * 0.16 + hash21(cell) * 9.0;
  vec2 r = hash22(cell + floor(beat) * 7.0);
  if (r.x > 0.30) return sum;
  vec2 from = p - (cell + 0.3 + 0.4 * hash22(cell + floor(beat) * 3.0)) / 2.6;
  float d = length(from), t = fract(beat), front = t * 0.11;
  return from / max(d, 1e-4) * sin((d - front) * 420.0) * exp(-pow((d - front) * 75.0, 2.0)) * (1.0 - t) * (1.0 - t);
}

void main() {
  landAt(vWorld.xz);
  vec3 ray = vWorld - uEye;
  float dist = length(ray);
  vec3 dir = ray / dist;
  // Two slow sets of ripples; they flatten out with distance.
  vec2 p = vWorld.xz;
  vec3 a = noised(p * vec2(9.0, 23.0) + vec2(uTime * 0.13, -uTime * 0.20));
  vec3 b = noised(ROT * p * vec2(23.0, 51.0) + vec2(-uTime * 0.22, -uTime * 0.15));
  vec2 slope = a.yz + 0.6 * b.yz;
  // Gusts: patches of rough water between the calm ones.
  slope *= 0.22 + 1.6 * smoothstep(0.35, 0.75, noise(p * 0.9 + uTime * vec2(-0.05, 0.03)));
  if (dist < 2.6) {
    slope += noised(p * 130.0 + uTime * 0.9).yz * 0.35 * (1.0 - dist / 2.6);
    slope += rings(p) * 2.6 * (1.0 - dist / 2.6);
  }

  vec2 uv = gl_FragCoord.xy / uResolution + slope * vec2(0.8, 2.4) * 0.0030 / (1.0 + dist * 0.10);
  vec3 mirror = texture(uMirror, clamp(uv, 0.003, 0.997)).rgb / uExposure;
  vec3 n = normalize(vec3(-slope.x * 0.045, 1.0, -slope.y * 0.045));
  float f = fresnel(saturate(dot(-dir, n)), 0.035);

  vec2 map = p / ${W} + vec2(0.5, 0.0);
  float deep = max(-texture(uHeight, map).r, 0.0);
  // Looking in: the bed near the shore, then the water's own colour.
  vec3 sky = mix(uHorizon, uZenith, 0.6) * 0.8 + uKeyHigh * 0.20 * cloudShade(p) + uKeyLow * max(uBodyDir.y, 0.0) * 0.3;
  vec3 bed = mix(here.rockLow, here.reed, 0.35) * (0.55 + 0.5 * noise(p * 60.0));
  vec3 body = mix(bed * sky * 0.7, here.water * sky, 1.0 - exp(-deep * 30.0));
  vec3 col = mix(body, mirror, saturate(f * 1.15 + 0.14));

  // Glitter: every ripple that happens to tilt the light this way.
  vec3 back = reflect(dir, normalize(vec3(-slope.x * 0.11, 1.0, -slope.y * 0.11)));
  float clear = reached(vec3(1.0, texture(uLowMap, map).rg));
  float mu = max(dot(back, uBodyDir), 0.0);
  col += uKeyBody * clear * (pow(mu, 700.0) * 9.0 + pow(mu, 60.0) * 0.16);

  // A thin bright line where it laps at the shore.
  float lap = 0.0035 + 0.0022 * sin(uTime * 0.8 + p.x * 21.0 + p.y * 17.0);
  col += (sky + uKeyHigh * 0.2) * 0.16 * smoothstep(0.0030, 0.0, abs(deep - lap)) * (1.0 - smoothstep(0.5, 2.0, dist));
  fragColor = finish(mix(col, withFog(col, vWorld), 0.75));
}
`;

/**
 * The cloud layer, as a few sheets at different heights. The climb goes through
 * them one by one; in the thick of it everything is white, and that is where
 * the scene changes from the valley to the planet.
 */
export const CLOUD_FRAGMENT = /* glsl */ `
uniform mat3  uBasis;
uniform vec2  uLens;
uniform float uWhite;      // 0 clear .. 1 inside the cloud
uniform float uRush;       // how far through it, for the billows going by
in vec2 vUv;
out vec4 fragColor;
void main() {
  vec3 dir = normalize(uBasis * vec3((vUv * 2.0 - 1.0) * uLens, 1.0));
  vec3 lit = uKeyHigh * mix(vec3(0.34), vec3(0.46, 0.49, 0.55), uDay) + uKeyLow * 0.55 + mix(uHorizon, uGlow, 0.35) * mix(0.9, 0.35, uDay);
  vec3 dim = mix(uHorizon, uZenith, 0.50) * mix(1.1, 0.95, uDay);
  vec3 sum = vec3(0.0);
  float left = 1.0;
  for (int i = 0; i < 5; i++) {
    if (uWhite > 0.985 || left < 0.03) break;
    // Nearest sheet first, seen from above or from below.
    float fi = dir.y < 0.0 ? float(4 - i) : float(i);
    float gap = 6.6 + fi * 0.85 - uEye.y;
    float t = gap / (abs(dir.y) < 0.02 ? 0.02 * sign(dir.y + 1e-4) : dir.y);
    if (t <= 0.0 || t > 30.0) continue;
    float fade = smoothstep(0.0, 0.9, abs(gap)) * (1.0 - smoothstep(14.0, 30.0, t));
    if (fade < 0.01) continue;
    vec2 p = (uEye.xz + dir.xz * t) * 0.42 + vec2(fi * 7.3 + uTime * 0.012, fi * 3.1);
    float d = fbm(p + 0.6 * noise(p * 0.7 + 5.0), t > 7.0 ? 3 : 4);
    float a = smoothstep(0.50 - 0.03 * fi, 0.74, d) * fade;
    float shade = smoothstep(0.50, 0.80, d);
    sum += left * a * mix(dim, lit, 0.35 + 0.65 * shade);
    left *= 1.0 - a * 0.92;
  }
  // Inside: not flat white, but billows rushing past.
  float rush = 0.0;
  vec2 face = (vUv * 2.0 - 1.0) * uLens;
  for (int k = 0; k < 3; k++) {
    if (uWhite < 0.005) break;
    float ph = fract(uRush + float(k) / 3.0);
    rush += fbm(face * 7.0 * exp2(-2.2 * ph) + vec2(3.37, 7.71) + float(k) * vec2(19.13, 11.57), 5) * (1.0 - abs(2.0 * ph - 1.0)) / 1.5;
  }
  vec3 inside = mix(dim, lit, smoothstep(0.18, 0.78, rush) * 1.15);
  sum = mix(sum, inside, uWhite);
  left *= 1.0 - uWhite;
  fragColor = vec4(sum * uExposure, 1.0 - left);
}
`;

/**
 * Fog with a body: walked through from the eye to whatever stands there, a
 * quarter of the size. It lies on the water in drifting banks, closes off what
 * is far ahead, and takes the light only where a ridge does not stand in the
 * way, which is what makes shafts. Light in, and how much is left of what is behind.
 */
export const FOG_FRAGMENT = /* glsl */ `
uniform sampler2D uDepth;
uniform sampler2D uHeight;
uniform sampler2D uLight;
uniform sampler2D uLowMap;
uniform mat3 uBasis;
uniform vec2 uLens;
uniform vec2 uPlanes;      // turns a stored depth into distance along the view
in vec2 vUv;
out vec4 fragColor;
void main() {
  vec3 ray = uBasis * vec3((vUv * 2.0 - 1.0) * uLens, 1.0);
  float ahead = min(uPlanes.y / (texture(uDepth, vUv).r * 2.0 - 1.0 - uPlanes.x), 13.0);
  float unit = length(ray);
  vec3 dir = ray / unit;
  float mu = max(dot(dir, uBodyDir), 0.0);
  vec3 key = uKeyBody * (0.075 + 0.16 * pow(mu, 4.0) + 0.50 * pow(mu, 24.0));
  vec3 air = mix(skyColor(normalize(vec3(dir.x, 0.05, dir.z))), uZenith, 0.20) * 0.92;
  float jitter = interleavedGradientNoise(gl_FragCoord.xy);
  const int STEPS = 12;
  vec3 sum = vec3(0.0);
  float left = 1.0, before = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float k = (float(i) + 1.0) / float(STEPS);
    float next = ahead * k * sqrt(k);
    float t = mix(before, next, jitter), part = (next - before) * unit;
    before = next;
    vec3 p = uEye + ray * t;
    if (p.y > 2.4 && dir.y > 0.0) break;
    vec2 q = p.xz * 0.62 + vec2(p.y * 1.1 - uTime * 0.030, uTime * 0.012 - p.y * 0.7);
    float bank = smoothstep(0.42, 0.80, 0.62 * noise(q) + 0.38 * noise(ROT * q * 2.7 + uTime * 0.022));
    float y = max(p.y, 0.0);
    // Banks low over the water, and a wall of it standing further on.
    float lying = exp(-y * 8.0) * (0.10 + 1.15 * bank);
    float wall = smoothstep(3.8, 10.5, t) * exp(-y * 1.7) * (0.25 + 1.2 * bank);
    float thick = (0.42 * lying * smoothstep(0.1, 0.9, t) + 0.52 * wall) * uMist * TRAIT(MIST, whereAt(p.xz));
    if (thick < 1e-4) continue;
    vec2 uv = p.xz / ${W} + vec2(0.5, 0.0);
    // The higher above the ground, the lower the ridges stand.
    float up = max(p.y - textureLod(uHeight, uv, 2.0).r, 0.0) * 0.55;
    float lit = reached(vec3(textureLod(uLight, uv, 2.0).b, textureLod(uLowMap, uv, 2.0).rg) - up);
    float pass = exp(-thick * part);
    sum += left * (1.0 - pass) * (air + key * lit);
    left *= pass;
  }
  fragColor = vec4(min(sum * uExposure, 30.0), left);
}
`;

/** Earth from space. Ground and city lights are NASA's Blue Marble and Black Marble. */
export const EARTH_FRAGMENT = /* glsl */ `
uniform sampler2D uGround;
uniform sampler2D uCities;
uniform float uDistance;   // from the centre, in radii
uniform vec2  uShift;      // where the globe sits on the screen
uniform vec2  uLens;
uniform vec3  uCentre;     // the point below the camera
uniform vec3  uNorth;
uniform vec3  uGlobe;      // where the sun is: right, up, toward the camera
in vec2 vUv;
out vec4 fragColor;
float veil(vec3 p) {
  vec3 q = p * 3.1;
  q += 0.9 * vec3(noise3(q * 1.3 + 3.0), noise3(q * 1.3 + 11.0), noise3(q * 1.3 + 23.0));
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise3(q); q = q * 2.13 + 4.7; a *= 0.5; }
  return s;
}
void main() {
  vec2 q = (vUv * 2.0 - 1.0) * uLens - uShift;
  vec3 east = cross(uNorth, uCentre);
  vec3 dir = normalize(-uCentre + east * q.x + uNorth * q.y);
  vec3 eye = uCentre * uDistance;
  vec3 sun = normalize(east * uGlobe.x + uNorth * uGlobe.y + uCentre * uGlobe.z);

  float b = dot(eye, dir);
  float closest = length(eye - dir * b);
  float disc = b * b - dot(eye, eye) + 1.0;

  // Space is black by day as well.
  vec3 col = uAir * 0.004 + stars(dir, 1.0) * 0.55;

  // Air: a thin shell, bright only where the sun gets to it.
  vec3 limb = normalize(eye - dir * b);
  float day = smoothstep(-0.25, 0.55, dot(limb, sun));
  vec3 air = mix(uAir, uSnow, 0.10) * 1.5;
  float outside = max(closest - 1.0, 0.0);
  col += air * (exp(-outside * 42.0) * 0.9 + exp(-outside * 9.0) * 0.06) * day * step(b, 0.0);

  if (disc > 0.0 && b < 0.0) {
    vec3 p = eye + dir * (-b - sqrt(disc));
    float lat = asin(clamp(p.y, -1.0, 1.0));
    vec2 uv = vec2(atan(p.x, p.z) / TAU + 0.5, 0.5 - lat / PI);
    // atan jumps at the date line; take the smoother of the two derivatives.
    vec2 uv2 = vec2(fract(uv.x + 0.5) - 0.5, uv.y);
    vec2 dx = abs(dFdx(uv.x)) < abs(dFdx(uv2.x)) ? dFdx(uv) : dFdx(uv2);
    vec2 dy = abs(dFdy(uv.x)) < abs(dFdy(uv2.x)) ? dFdy(uv) : dFdy(uv2);
    vec3 ground = textureGrad(uGround, uv, dx, dy).rgb;
    float sea = smoothstep(0.02, 0.16, ground.b - ground.r);
    ground *= ground;
    float lights = textureGrad(uCities, uv, dx, dy).r;

    float ndl = dot(p, sun);
    float lit = smoothstep(-0.10, 0.45, ndl);
    float view = max(dot(p, -dir), 0.0);
    float c = veil(p + vec3(uTime * 0.0012, 0.0, 0.0));
    float cloud = smoothstep(0.50, 0.70, c);
    float shadow = smoothstep(0.50, 0.70, veil(p + sun * 0.012 + vec3(uTime * 0.0012, 0.0, 0.0)));

    vec3 h = normalize(sun - dir);
    vec3 warm = mix(vec3(1.0), uWarm, 1.0 - smoothstep(0.0, 0.45, ndl));
    vec3 surface = ground * (1.0 - 0.45 * shadow) * 2.1;
    surface += sea * pow(max(dot(p, h), 0.0), 60.0) * 0.55 * warm;
    surface = mix(surface, vec3(0.92) * (0.75 + 0.5 * (cloud - 0.5)), cloud * 0.90);
    vec3 night = ground * vec3(0.010, 0.014, 0.040) + uLamp * vec3(1.0, 0.85, 0.62) * max(lights - 0.05, 0.0) * 2.8 * (1.0 - 0.75 * cloud)
               + vec3(0.002, 0.003, 0.008) * cloud;
    vec3 globe = mix(night, surface * warm, lit);
    float rim = pow(saturate(1.0 - view), 2.6);
    globe = mix(globe, air * (0.04 + 1.05 * smoothstep(-0.25, 0.5, ndl)), rim * 0.85);
    float cover = smoothstep(0.0, 0.006, disc);
    col = mix(col, globe, cover);
  }
  fragColor = vec4(col, 1.0);
}
`;
