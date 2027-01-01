/**
 * The camera: the scene is drawn into a multisampled HDR target, and this turns
 * it into a picture. A lens with a depth of field, fog that was walked through
 * at a quarter of the size, bloom from a chain of half-size copies, shafts of
 * light from the low sun or the moon, then a film curve, a little grading, a vignette
 * and dither.
 */
import type { ShaderProgram, UniformValue } from '../shader';

const COPY = /* glsl */ `
in vec2 vUv;
out vec4 o;
`;
/** Half size, 13 taps (Jimenez 2014): steady under a moving camera where a plain box would flicker. */
export const POST_DOWN = COPY + /* glsl */ `
uniform sampler2D uFrom;
uniform vec2 uTexel;
uniform float uFirst;
vec3 T(float x, float y) { return texture(uFrom, vUv + vec2(x, y) * uTexel).rgb; }
// The first step tames single blazing pixels, which would pulse as they move.
vec3 calm(vec3 c) { return uFirst > 0.5 ? c / (1.0 + 0.10 * max(c.r, max(c.g, c.b))) : c; }
void main() {
  vec3 mid = T(-1.0, -1.0) + T(1.0, -1.0) + T(-1.0, 1.0) + T(1.0, 1.0);
  vec3 cross_ = T(0.0, -2.0) + T(-2.0, 0.0) + T(2.0, 0.0) + T(0.0, 2.0);
  vec3 far = T(-2.0, -2.0) + T(2.0, -2.0) + T(-2.0, 2.0) + T(2.0, 2.0);
  o = vec4(calm(mid * 0.125 + cross_ * 0.0625 + far * 0.03125 + T(0.0, 0.0) * 0.125), 1.0);
}
`;
export const POST_UP = COPY + /* glsl */ `
uniform sampler2D uFrom;
uniform vec2 uTexel;
vec3 T(float x, float y) { return texture(uFrom, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  o = vec4((T(-1.0, -1.0) + T(1.0, -1.0) + T(-1.0, 1.0) + T(1.0, 1.0)
    + 2.0 * (T(0.0, -1.0) + T(-1.0, 0.0) + T(1.0, 0.0) + T(0.0, 1.0)) + 4.0 * T(0.0, 0.0)) / 16.0, 1.0);
}
`;
/** Smears what is bright around the light away from it; ridges in front cut the shafts out. */
export const POST_RAYS = COPY + /* glsl */ `
uniform sampler2D uFrom;
uniform vec2 uAt;
uniform float uAspect;
void main() {
  vec2 way = (uAt - vUv) * 0.92 / 28.0;
  vec2 p = vUv + way * interleavedGradientNoise(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  float w = 1.0, all = 0.0;
  for (int i = 0; i < 28; i++) {
    vec2 off = (p - uAt) * vec2(uAspect, 1.0);
    vec3 c = texture(uFrom, p).rgb;
    sum += w * c * smoothstep(0.45, 1.5, max(c.r, max(c.g, c.b))) * exp(-dot(off, off) * 14.0);
    all += w;
    w *= 0.965;
    p += way;
  }
  o = vec4(sum / all, 1.0);
}
`;
/** Distance along the view, and the blur a thin lens gives it, in pixels of the full picture: negative in front of the focus. */
const LENS = /* glsl */ `
uniform sampler2D uDepth;
uniform vec2 uPlanes;
uniform vec3 uFocus;       // one over the distance in focus, strength in front of it, strength behind
float ahead(vec2 uv) { return uPlanes.y / (texture(uDepth, uv).r * 2.0 - 1.0 - uPlanes.x); }
float blur(float d) {
  float off = uFocus.x - 1.0 / d;
  // The sky stays sharp, stars and all, and there is some room in front of the focus.
  return off > 0.0 ? off * uFocus.z * (1.0 - smoothstep(20.0, 30.0, d)) : max(min(off + 0.30, 0.0) * uFocus.y, -uFocus.y * 2.2);
}
`;
/** What is out of focus, half the size. A pixel takes from those around it whose own blur reaches it. */
export const POST_LENS = COPY + LENS + /* glsl */ `
uniform sampler2D uFrom;
uniform vec2 uTexel;
uniform float uReach;
void main() {
  float here = blur(ahead(vUv)), own = abs(here);
  vec3 sum = texture(uFrom, vUv).rgb;
  float all = 1.0, front = 0.0;
  for (int i = 1; i < 19; i++) {
    float r = uReach * sqrt(float(i) / 18.0), a = float(i) * 2.39996;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uTexel;
    float there = blur(ahead(uv)), size = abs(there);
    // What is behind a sharp edge must not smear over it; what is in front may.
    if (there > here) size = min(size, own);
    float w = smoothstep(r - 1.5, r + 0.5, size);
    vec3 c = texture(uFrom, uv).rgb;
    // Highlights keep their weight and open up into discs.
    w *= 1.0 + 0.6 * min(max(c.r, max(c.g, c.b)), 4.0);
    sum += c * w;
    all += w;
    front += there < 0.0 && there < here ? smoothstep(r - 1.5, r + 0.5, -there) : 0.0;
  }
  o = vec4(sum / all, saturate(max(smoothstep(0.6, 2.2, own), front / 6.5)));
}
`;
/** The steps through the fog start off jittered in a four by four pattern; its mean, kept to one side of every edge. */
export const POST_STILL = COPY + LENS + /* glsl */ `
uniform sampler2D uFrom;
void main() {
  vec2 t = 1.0 / vec2(textureSize(uFrom, 0));
  float d = 1.0 / ahead(vUv), all = 0.0;
  vec4 sum = vec4(0.0);
  for (int j = -2; j < 2; j++) for (int i = -2; i < 2; i++) {
    vec2 uv = vUv + vec2(i, j) * t;
    float w = 1.0 / (0.03 + abs(1.0 / ahead(uv) - d));
    sum += texture(uFrom, uv) * w;
    all += w;
  }
  o = sum / all;
}
`;
export const POST_FINAL = COPY + LENS + /* glsl */ `
uniform sampler2D uSoft;
uniform sampler2D uFog;
uniform float uHaste;      // how far a fast climb smears the picture outward
uniform float uDeep;       // there is a depth to work with
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uRays;
uniform float uRayStrength;
uniform float uBloomStrength;
uniform float uNight;
uniform float uAspect;
// The steps of the shafts start off jittered; the mean over four by four pixels takes the grain out.
vec3 shafts(vec2 uv) {
  vec2 t = 1.0 / vec2(textureSize(uRays, 0));
  return 0.25 * (texture(uRays, uv + t * vec2(-1.0, -1.0)).rgb + texture(uRays, uv + t * vec2(1.0, -1.0)).rgb
               + texture(uRays, uv + t * vec2(-1.0, 1.0)).rgb + texture(uRays, uv + t).rgb);
}
// The fog is coarse: of the four nearest points, those as far away as this one count.
vec4 fog(vec2 uv) {
  vec2 size = vec2(textureSize(uFog, 0)), at = uv * size - 0.5, base = floor(at), f = at - base;
  float d = 1.0 / ahead(uv), all = 0.0;
  vec4 sum = vec4(0.0);
  for (int k = 0; k < 4; k++) {
    vec2 c = vec2(k & 1, k >> 1), p = (base + c + 0.5) / size;
    vec2 near = mix(1.0 - f, f, c);
    float w = (near.x * near.y + 1e-3) / (0.02 + abs(1.0 / ahead(p) - d));
    sum += texture(uFog, p) * w;
    all += w;
  }
  return sum / all;
}
void main() {
  vec3 c = texture(uScene, vUv).rgb;
  if (uDeep > 0.5) {
    vec4 soft = texture(uSoft, vUv);
    c = mix(c, soft.rgb, soft.a);
    vec4 mist = fog(vUv);
    c = c * mist.a + mist.rgb;
  }
  if (uHaste > 0.001) {
    vec2 out_ = (vUv - 0.5) * uHaste;
    float j = interleavedGradientNoise(gl_FragCoord.xy);
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 12; i++) sum += texture(uScene, vUv - out_ * (float(i) + j) / 12.0).rgb;
    c = mix(c, sum / 12.0, smoothstep(0.0, 0.02, uHaste));
  }
  c = mix(c, texture(uBloom, vUv).rgb, uBloomStrength);
  c += shafts(vUv) * uRayStrength;
  c = tonemapACES(c * 0.92);
  // Moonlit eyes see less colour in the shadows; daylight gets a touch more.
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(grey), c, mix(1.05, 0.96 + 0.20 * grey, uNight));
  vec2 v = (vUv - 0.5) * vec2(mix(1.0, uAspect, 0.35), 1.0);
  c *= 1.0 - dot(v, v) * mix(0.28, 0.46, uNight);
  o = vec4(dither(linearToSRGB(saturate(c)), gl_FragCoord.xy), 1.0);
}
`;

interface Level { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }

/** What the camera needs to know of a scene that has depth. */
export interface Look {
  /** Turns stored depth into distance. */
  planes: [number, number];
  /** Distance in focus. */
  focus: number;
  /** The fog program's uniforms. */
  fog: Record<string, UniformValue>;
}

export class Post {
  private scene: { fbo: WebGLFramebuffer; colour: WebGLRenderbuffer; depth: WebGLRenderbuffer } | null = null;
  private resolved: Level | null = null;
  private chain: Level[] = [];
  private rays: Level | null = null;
  private soft: Level | null = null;
  private fog: Level | null = null;
  private haze: Level | null = null;
  private depth: WebGLTexture | null = null;
  private w = 0;
  private h = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly programs: Record<string, ShaderProgram>,
    private readonly vao: WebGLVertexArrayObject | null,
  ) {}

  /** Binds the HDR target; draw the scene after this. */
  begin(w: number, h: number): void {
    if (w !== this.w || h !== this.h || !this.scene) this.resize(w, h);
    this.bind();
  }

  bind(): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene!.fbo);
    gl.viewport(0, 0, this.w, this.h);
  }

  /** `at` is where the light stands on the screen (0..1), or null when it is out of sight. */
  end(at: [number, number] | null, strength: number, night: number, haste: number, look?: Look): void {
    const { gl, w, h } = this;
    const resolved = this.resolved!;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.scene!.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resolved.fbo);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, look ? gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT : gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);

    let from = resolved;
    this.chain.forEach((to, i) => {
      this.pass('down', to, { uFrom: from.tex, uTexel: [1 / from.w, 1 / from.h], uFirst: i === 0 ? 1 : 0 });
      from = to;
    });
    // Back up, each size added to the one above it.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    gl.blendColor(0, 0, 0, 0.62);
    for (let i = this.chain.length - 2; i >= 0; i--) {
      const small = this.chain[i + 1];
      this.pass('up', this.chain[i], { uFrom: small.tex, uTexel: [1 / small.w, 1 / small.h] });
    }
    gl.disable(gl.BLEND);

    const aspect = w / h;
    let lens: Record<string, UniformValue> = {};
    if (look) {
      // Blur is a share of the picture's height, so that every screen has the same lens.
      const px = h / 945;
      lens = { uDepth: this.depth!, uPlanes: look.planes, uFocus: [1 / look.focus, 3.8 * px, 3.3 * px] };
      this.pass('fog', this.fog!, { ...look.fog, uDepth: this.depth!, uPlanes: look.planes });
      this.pass('still', this.haze!, { ...lens, uFrom: this.fog!.tex });
      this.pass('lens', this.soft!, { ...lens, uFrom: resolved.tex, uTexel: [1 / w, 1 / h], uReach: 8.5 * px });
    }
    const shafts = at && strength > 0.01 ? strength : 0;
    if (shafts) this.pass('rays', this.rays!, { uFrom: this.chain[0].tex, uAt: at!, uAspect: aspect });
    this.pass('final', null, {
      ...lens, uDeep: look ? 1 : 0, uDepth: this.depth!, uSoft: this.soft!.tex, uFog: this.haze!.tex,
      uScene: resolved.tex, uBloom: this.chain[0].tex, uRays: this.rays!.tex,
      uRayStrength: shafts, uBloomStrength: 0.10 + 0.05 * night, uNight: night, uAspect: aspect, uHaste: haste,
    });
  }

  private pass(name: string, to: Level | null, uniforms: Record<string, UniformValue>): void {
    const { gl } = this;
    const p = this.programs[name];
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fbo : null);
    gl.viewport(0, 0, to ? to.w : this.w, to ? to.h : this.h);
    p.use();
    p.setAll(uniforms);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private level(w: number, h: number, format: number = this.gl.R11F_G11F_B10F): Level {
    const { gl } = this;
    w = Math.max(1, w); h = Math.max(1, h);
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }

  private resize(w: number, h: number): void {
    const { gl } = this;
    this.dispose();
    this.w = w; this.h = h;
    // Four samples a pixel are 32 bytes of it; on a very large canvas two have to do.
    const want = w * h > 3.2e6 ? 2 : 4;
    const samples = Math.min(want, gl.getParameter(gl.MAX_SAMPLES) as number);
    const store = (format: number, point: number) => {
      const rb = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, rb);
      return rb;
    };
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    this.scene = { fbo, colour: store(gl.R11F_G11F_B10F, gl.COLOR_ATTACHMENT0), depth: store(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT) };
    this.resolved = this.level(w, h);
    this.depth = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.depth);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depth, 0);
    this.soft = this.level(w >> 1, h >> 1, gl.RGBA16F);
    this.fog = this.level(w >> 2, h >> 2, gl.RGBA16F);
    this.haze = this.level(w >> 2, h >> 2, gl.RGBA16F);
    for (let i = 1, a = w >> 1, b = h >> 1; i <= 6 && Math.min(a, b) > 6; i++, a >>= 1, b >>= 1) this.chain.push(this.level(a, b));
    this.rays = this.level(w >> 2, h >> 2);
  }

  dispose(): void {
    const { gl } = this;
    for (const l of [this.resolved, this.rays, this.soft, this.fog, this.haze, ...this.chain]) {
      if (!l) continue;
      gl.deleteTexture(l.tex);
      gl.deleteFramebuffer(l.fbo);
    }
    this.chain = [];
    this.resolved = this.rays = this.soft = this.fog = this.haze = null;
    gl.deleteTexture(this.depth);
    this.depth = null;
    if (this.scene) {
      gl.deleteFramebuffer(this.scene.fbo);
      gl.deleteRenderbuffer(this.scene.colour);
      gl.deleteRenderbuffer(this.scene.depth);
      this.scene = null;
    }
  }
}
