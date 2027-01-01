/**
 * The hero terrain as ordinary geometry, without end.
 *
 * The camera flies up a valley that is made as it goes. The land is generated
 * on the GPU into maps that wrap round: heights, gullies cut into them, then
 * normals, skylines for the shadows, and sky openness. A strip of new land is added every
 * second or so, far ahead where the haze still hides it, over the strip the
 * camera has left behind. A frame is then a displaced mesh that looks its
 * lighting up, water, a sky, and what lives there: no rays are marched, and only
 * the blocks of land the camera can see are drawn (blocks.ts).
 *
 * daylight.ts says what the light is like, scene.glsl.ts and life.glsl.ts draw
 * it, and post.ts makes a picture of it.
 */
import type { GpuCapabilities } from '../gl-context';
import type { SurfaceScene } from '../shader-surface';
import { srgbToLinear } from '../color';
import { PendingShaderProgram, type ShaderProgram, type UniformValue } from '../shader';
import { GLSL_COMMON } from '../shaders/common.glsl';
import { ACROSS, BLOCK, Blocks, FINE, type Seen } from './blocks';
import { BAKE_BASE, BAKE_COPY, BAKE_ERODE, BAKE_LIGHT, BAKE_LOW, BAKE_RELIEF, FULLSCREEN_VERTEX, WORLD, valleyX } from './terrain.glsl';
import { CLOUD_FRAGMENT, EARTH_FRAGMENT, FOG_FRAGMENT, LAND_FRAGMENT, LAND_VERTEX, SCENE_COMMON, SKY_FRAGMENT, WATER_FRAGMENT, WATER_VERTEX } from './scene.glsl';
import {
  BAKE_PLANTS, BIRD_VERTEX, FLAKE_FRAGMENT, FLAKE_VERTEX, GRASS_FRAGMENT, GRASS_VERTEX, MIST_FRAGMENT, MIST_VERTEX, MODEL_FRAGMENT, MOTE_FRAGMENT,
  MOTE_VERTEX, NEAR_VERTEX, PROP_VERTEX, SMOKE_FRAGMENT, SMOKE_VERTEX, TREE_FRAGMENT, TREE_VERTEX,
} from './life.glsl';
import { HIGH_WAY, LOW_WAYS, daylight, readDaylight, type Daylight, type DaylightColours } from './daylight';
import { LANDS, TONES, landAt, readLands } from './lands';
import { Models, type ModelName } from './models';
import { POST_DOWN, POST_FINAL, POST_LENS, POST_STILL, POST_RAYS, POST_UP, Post } from './post';

const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';
const TEXTURE_MAX_ANISOTROPY = 0x84fe;

/** World units a second, with nobody touching anything. */
const CRUISE = 0.13;
/** Where the flight passes at uTime 60, the moment the stills show. */
const START_Z = 31;
/** How far scrolling through the hero carries the camera on top of that. */
const SCROLL_Z = 2.2;
/** Land kept behind the camera, and made ahead of it. */
const BEHIND = 3;
const AHEAD = 18;
/** Rows of map finished per step; also how far the camera gets between steps. */
const STRIP = 32;
/** How far lighting reaches: rows are lit this much later than they are raised. */
const LIGHT_REACH = 2.5;
/** The ground: squares along a block, and the distance at which the next level takes over. The last goes on for ever. */
const GROUND = [[64, 2.2], [32, 6.6], [16, 99]];
const GROUND_SMALL = [[32, 2.4], [16, 99]];
const GROUND_MIRROR = [[16, 4.5], [8, 99]];
/** How far one sees. */
const DEPTH = 12.6;
/** Trees as models with branches, then as three skirts, then as one plain cone. */
const NEAR = 4.2;
const MIDDLE = 7;
/** A modelled thing this many times its size away is drawn plainer. */
const PLAINER = 60;
/** In the order the survey numbers them. */
const TREE_MODELS: readonly ModelName[] = ['conifer', 'spruce', 'birch', 'cactus', 'boulder', 'cherry'];
const GRASS_REACH = 3.2;
const MOTES = 170;
const SCARVES = 26;
/** Flying height over the river: a few treetops. */
const CRUISE_Y = 0.15;
/** Eagles: which one, and 0 for the two ahead over the river, 1 for those far off, 2 for the pair by the slopes. */
const EAGLES = [[0, 0], [1, 0], [0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [0, 2], [1, 2]];
/** The flight ends over Serbia. Degrees. */
const HOME = { lat: 43.2, lon: 20.6 };
/** Scroll (0..1) at which the valley gives way to the planet, inside the cloud. */
const SWAP = 0.47;
/** What the scene's clock starts at, in seconds. */
const START_S = 60;
/** Side of the tile of throws that decides where trees stand, and what kind. */
const DICE = 256;
/** Every so many units something stands on a bank; what, goes round in turn. */
const PLACE = 2.7;
const PLACE_FIRST = 32.45;
const PARTING = ['house', 'deer', 'sight', 'deer'] as const;
/** What there is to see in each landscape. */
const SIGHTS = ['boat', 'boat', 'arch', 'torii', 'floe'] as const;
const SIZE = { cabin: 0.088, jetty: 0.150, boat: 0.080, deer: 0.0200, arch: 0.80, torii: 0.42, floe: 0.34 };

type Vec3 = [number, number, number];
type Uniforms = Record<string, UniformValue>;
/** Instances kept on the GPU until a different set of blocks is wanted. */
interface Batch { vao: WebGLVertexArrayObject | null; buffer: WebGLBuffer | null; key: number; count: number }
/** A row of blocks on its way back from the GPU. */
interface Survey { row: number; buffer: WebGLBuffer | null; sync: WebGLSync | null; age: number }

interface Target { tex: WebGLTexture; fbo: WebGLFramebuffer; depth: WebGLRenderbuffer | null; w: number; h: number }

/** The hero's SceneFactory. Throws where the GPU cannot render to float textures. */
export function createTerrainScene(gl: WebGL2RenderingContext, caps: GpuCapabilities): SurfaceScene {
  if (!caps.colorBufferFloat) throw new Error('Float render targets are not available.');
  const canvas = gl.canvas as HTMLCanvasElement;
  return new TerrainScene(gl, caps.anisotropy, Math.max(canvas.clientWidth, canvas.clientHeight) < 1000);
}

export class TerrainScene implements SurfaceScene {
  private readonly pending: Record<string, PendingShaderProgram> = {};
  private readonly programs: Record<string, ShaderProgram> = {};
  private readonly vao: WebGLVertexArrayObject | null;
  private height: Target | null = null;
  private light: Target | null = null;
  private low: Target | null = null;
  private mirror: Target | null = null;
  private indices: WebGLBuffer | null = null;
  /** Where the triangles of each level of the ground start, by squares along a block. */
  private readonly patches = new Map<number, number>();
  private base: Target | null = null;
  private exact: Target | null = null;
  private linked = false;
  /** Rows finished so far, counted from z = 0: raised, and lit. */
  private raised = 0;
  private lit = 0;
  /** Rows of blocks measured, and those still coming back. */
  private surveyed = 0;
  private surveys: Survey[] = [];
  private relief: Target | null = null;
  private plants: Target | null = null;
  private readonly blocks = new Blocks();
  private readonly batches = new Map<string, Batch>();
  /** Cells of the forest along a block, tufts of grass along a block. */
  private readonly cells: number;
  private readonly tufts: number;
  private day: WebGLTexture | null = null;
  private lights: WebGLTexture | null = null;
  private models: Models | null = null;
  private post: Post | null = null;
  private dice: WebGLTexture | null = null;
  private lands: WebGLTexture | null = null;
  private readonly tones = readLands();
  private readonly throws = new Uint8Array(DICE * DICE * 4);
  private readonly colours: DaylightColours = readDaylight();
  private disposed = false;
  private readonly size: number;
  private z = START_Z;

  constructor(private readonly gl: WebGL2RenderingContext, private readonly aniso: number, private readonly small = false) {
    this.size = small ? 1024 : 2048;
    // Trees and grass stand further apart on a small screen.
    this.cells = small ? 12 : 15;
    this.tufts = small ? 40 : 60;
    this.vao = gl.createVertexArray();
    const full = HEAD + FULLSCREEN_VERTEX;
    const add = (name: string, vs: string, fs: string) => {
      this.pending[name] = new PendingShaderProgram(gl, vs, fs);
    };
    add('base', full, HEAD + GLSL_COMMON + BAKE_BASE);
    add('erode', full, HEAD + GLSL_COMMON + BAKE_ERODE);
    add('copy', full, HEAD + BAKE_COPY);
    add('bakeLight', full, HEAD + GLSL_COMMON + BAKE_LIGHT);
    add('bakeLow', full, HEAD + GLSL_COMMON + BAKE_LOW);
    add('relief', full, HEAD + BAKE_RELIEF);
    add('plants', full, HEAD + GLSL_COMMON + BAKE_PLANTS);
    // What the camera sees shares its light and air; what stands in it finds its own place.
    const scene = (name: string, vs: string, fs: string) => add(name, vs, HEAD + GLSL_COMMON + SCENE_COMMON + fs);
    const placed = HEAD + GLSL_COMMON;
    scene('land', placed + LAND_VERTEX, LAND_FRAGMENT);
    scene('sky', full, SKY_FRAGMENT);
    scene('water', HEAD + WATER_VERTEX, WATER_FRAGMENT);
    scene('cloud', full, CLOUD_FRAGMENT);
    scene('earth', full, EARTH_FRAGMENT);
    scene('fog', full, FOG_FRAGMENT);
    scene('tree', placed + TREE_VERTEX, TREE_FRAGMENT);
    scene('near', placed + NEAR_VERTEX, MODEL_FRAGMENT);
    scene('prop', placed + PROP_VERTEX, MODEL_FRAGMENT);
    scene('smoke', HEAD + SMOKE_VERTEX, SMOKE_FRAGMENT);
    scene('grass', placed + GRASS_VERTEX, GRASS_FRAGMENT);
    scene('mist', HEAD + MIST_VERTEX, MIST_FRAGMENT);
    scene('mote', placed + MOTE_VERTEX, MOTE_FRAGMENT);
    scene('bird', HEAD + BIRD_VERTEX, MODEL_FRAGMENT);
    scene('flake', placed + FLAKE_VERTEX, FLAKE_FRAGMENT);
    add('down', full, HEAD + POST_DOWN);
    add('up', full, HEAD + POST_UP);
    add('rays', full, HEAD + GLSL_COMMON + POST_RAYS);
    add('lens', full, HEAD + GLSL_COMMON + POST_LENS);
    add('still', full, HEAD + GLSL_COMMON + POST_STILL);
    add('final', full, HEAD + GLSL_COMMON + POST_FINAL);
    // Always the same throws, so the valley is the same valley every time.
    let seed = 20417;
    for (let i = 0; i < this.throws.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      this.throws[i] = seed >>> 24;
    }
  }

  /**
   * Makes the land in view a strip at a time, so a slow GPU never blocks the
   * page: the map is millions of texels, and gullies and shadows are heavy.
   */
  prepare(): boolean {
    const { gl, size } = this;
    if (!this.linked) {
      // A few at a time, and all of them before the GPU has anything else to do.
      let spare = 3;
      for (const [name, p] of Object.entries(this.pending)) {
        if (this.programs[name]) continue;
        if (!spare-- || !p.ready) return false;
        this.programs[name] = p.finish();
      }
      this.linked = true;
      this.base = this.target(size, size, gl.R32F, false);
      this.exact = this.target(size, size, gl.R32F, false);
      this.height = this.target(size, size, gl.R16F, true);
      this.light = this.target(size, size, gl.RGBA8, true);
      this.low = this.target(size, size, gl.RG8, true);
      this.relief = this.target(ACROSS * FINE, ACROSS * FINE, gl.RGBA16F, false);
      this.plants = this.target(ACROSS * this.cells, ACROSS * this.cells, gl.RGBA8, false);
      this.grid();
      this.post = new Post(gl, this.programs, this.vao);
      this.dice = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.dice);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, DICE, DICE);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, DICE, DICE, gl.RGBA, gl.UNSIGNED_BYTE, this.throws);
      this.lands = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.lands);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.SRGB8_ALPHA8, TONES, LANDS.length);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TONES, LANDS.length, gl.RGBA, gl.UNSIGNED_BYTE, this.tones);
      for (const t of [this.height, this.light, this.low]) {
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        if (this.aniso > 1) gl.texParameterf(gl.TEXTURE_2D, TEXTURE_MAX_ANISOTROPY, Math.min(8, this.aniso));
      }
      this.restart(Math.floor(((START_Z - BEHIND - LIGHT_REACH) * size) / WORLD));
    }
    for (let i = 0; i < 2; i++) {
      if (this.extend()) continue;
      if (!this.collect()) return false;
      this.load();
      return true;
    }
    return false;
  }

  private restart(row: number): void {
    this.raised = this.lit = row;
    this.surveyed = Math.ceil(row / (this.size / ACROSS));
    this.blocks.clear();
  }

  /** Adds one strip of land if the camera is close enough to need it. */
  private extend(): boolean {
    const { base, exact, height, light, low, size } = this;
    if (!base || !exact || !height || !light || !low) return false;
    const perUnit = size / WORLD;
    // Parked for an hour or thrown far ahead: start again from here.
    const first = Math.floor((this.z - BEHIND - LIGHT_REACH) * perUnit);
    if (this.raised < first) this.restart(first);
    if (this.raised >= (this.z + AHEAD) * perUnit) return false;

    // Each pass reads a little beyond its own rows, so each stops short of the one before.
    const margin = 8;
    const reach = Math.ceil(LIGHT_REACH * perUnit);
    const to = this.raised + STRIP;
    this.bake('base', base, {}, this.raised, to);
    this.bake('erode', exact, { uBase: base.tex, uHomes: homes(this.raised / perUnit) }, this.raised - margin, to - margin);
    this.bake('copy', height, { uExact: exact.tex }, this.raised - margin, to - margin);
    const litTo = to - margin - reach;
    if (litTo > this.lit) {
      const maps = { uExact: exact.tex, uHeight: height.tex };
      this.bake('bakeLight', light, { ...maps, uWay: HIGH_WAY }, this.lit, litTo);
      this.bake('bakeLow', low, { ...maps, uWays: LOW_WAYS }, this.lit, litTo);
      this.lit = litTo;
    }
    this.raised = to;
    this.mipmap(height);
    this.mipmap(light);
    this.mipmap(low);
    while ((this.surveyed + 1) * (size / ACROSS) + margin <= this.lit) this.survey(this.surveyed++);
    return true;
  }

  /** Measures a finished row of blocks and asks for the result, without waiting for it. */
  private survey(row: number): void {
    const { gl, relief, plants, cells, programs } = this;
    if (!relief || !plants) return;
    const slot = ((row % ACROSS) + ACROSS) % ACROSS;
    const buffer = gl.createBuffer();
    const bytes = relief.w * FINE * 16;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes + plants.w * cells * 4, gl.STREAM_READ);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.SCISSOR_TEST);
    for (const [name, target, rows] of [['relief', relief, FINE], ['plants', plants, cells]] as const) {
      const p = programs[name];
      p.use();
      p.setAll({
        uExact: this.exact!.tex, uHeight: this.height!.tex, uLight: this.light!.tex, uLowMap: this.low!.tex,
        uDice: this.dice!, uLands: this.lands!, uHomes: homes(row * BLOCK), uCell: BLOCK / cells,
        uFirst: new Int32Array([row * rows]), uSize: new Int32Array([target.w]),
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.w, target.h);
      gl.scissor(0, slot * rows, target.w, rows);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, slot * rows, target.w, rows, gl.RGBA, name === 'relief' ? gl.FLOAT : gl.UNSIGNED_BYTE, name === 'relief' ? 0 : bytes);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.surveys.push({ row, buffer, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), age: 0 });
    gl.flush();
  }

  /** Takes in the measurements that have arrived. True when none are outstanding. */
  private collect(): boolean {
    const { gl, relief, plants, cells } = this;
    while (this.surveys.length && relief && plants) {
      const s = this.surveys[0];
      // A driver that never says so is asked outright after a while.
      if (s.sync && gl.getSyncParameter(s.sync, gl.SYNC_STATUS) !== gl.SIGNALED && s.age++ < 120) return false;
      const ground = new Float32Array(relief.w * FINE * 4), trees = new Uint8Array(plants.w * cells * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, s.buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, ground);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, ground.byteLength, trees);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteBuffer(s.buffer);
      gl.deleteSync(s.sync);
      this.surveys.shift();
      if (s.row * BLOCK > this.z - WORLD / 2) this.blocks.add(s.row, ground, trees, cells);
    }
    return true;
  }

  /** Runs one pass over rows [from, to), which may wrap round the end of the map. */
  private bake(name: string, target: Target, inputs: Record<string, UniformValue>, from: number, to: number): void {
    const { gl, size } = this;
    const p = this.programs[name];
    p.use();
    p.setAll(inputs);
    p.set('uFirst', new Int32Array([from]));
    p.set('uSize', new Int32Array([size]));
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, size, size);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.SCISSOR_TEST);
    const start = ((from % size) + size) % size;
    const rows = to - from;
    const head = Math.min(rows, size - start);
    gl.scissor(0, start, size, head);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (rows > head) {
      gl.scissor(0, 0, size, rows - head);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  private mipmap(t: Target): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  private target(w: number, h: number, format: number, mips: boolean, depth = false): Target {
    const { gl } = this;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, format, w, h);
    const filter = format === gl.R32F ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let rb: WebGLRenderbuffer | null = null;
    if (depth) {
      rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    }
    return { tex, fbo, depth: rb, w, h };
  }

  private free(t: Target | null): void {
    if (!t) return;
    this.gl.deleteTexture(t.tex);
    this.gl.deleteFramebuffer(t.fbo);
    if (t.depth) this.gl.deleteRenderbuffer(t.depth);
  }

  /** The triangles of a block, for every level of detail. */
  private grid(): void {
    const { gl } = this;
    const data: number[] = [];
    for (const n of [64, 32, 16, 8]) {
      this.patches.set(n, data.length * 2);
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const a = r * (n + 1) + c, up = a + n + 1;
          data.push(a, up, a + 1, a + 1, up, up + 1);
        }
      }
    }
    this.indices = gl.createBuffer();
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(data), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
  }

  /**
   * Binds the instances made of these lists of pairs, each pair used by that many
   * instances running. They go to the GPU only when the key has changed.
   */
  private batch(name: string, key: number, every: number, lists: () => Float32Array[]): number {
    const { gl } = this;
    let batch = this.batches.get(name);
    if (!batch) {
      batch = { vao: gl.createVertexArray(), buffer: gl.createBuffer(), key: NaN, count: 0 };
      this.batches.set(name, batch);
      gl.bindVertexArray(batch.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(0, every);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
    }
    gl.bindVertexArray(batch.vao);
    if (batch.key !== key) {
      const all = join(lists());
      gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, all, gl.DYNAMIC_DRAW);
      batch.key = key;
      batch.count = all.length / 2;
    }
    return batch.count;
  }

  draw(uniforms: Uniforms, width: number, height: number): void {
    const { gl, post } = this;
    const t = uniforms['uTime'] as number;
    const [mx, my] = uniforms['uMouse'] as number[];
    const scroll = uniforms['uScroll'] as number;
    if (this.loadEarth && (scroll > 0.005 || t > START_S + 8)) {
      this.loadEarth();
      this.loadEarth = null;
    }
    this.z = START_Z + (t - START_S) * CRUISE;
    // One strip is plenty at cruising speed; more only after a jump in time.
    for (let i = 0; i < 6 && this.extend(); i++);
    this.collect();
    const { height: land, light, low } = this;
    if (!land || !light || !low || !post) return;
    const aspect = width / height;
    const narrow = clamp01((1.5 - aspect) / 0.9);

    // Scrolling lifts the camera out of the valley and tips it over until it
    // looks straight down. Then it climbs faster and faster, through the clouds.
    const tip = smooth(Math.min(1, scroll / 0.30));
    const haste = 0.13 * smooth(clamp01((((uniforms['uSpeed'] as number) ?? 0) - 0.2) / 0.9));
    const climb = Math.max(0, scroll - 0.05);
    const altitude = CRUISE_Y + 5.6 * smooth(Math.min(1, scroll / 0.34)) + 0.018 * (Math.exp(climb * 15) - 1);
    const z = this.z + Math.min(scroll, 0.4) * SCROLL_Z * 2.5;
    const ahead = valleyX(z + 2.2);
    const calm = 1 - Math.min(1, scroll * 3);
    const eye: Vec3 = [
      valleyX(z) * (1 - 0.5 * tip) + mx * 0.08 + 0.04 * Math.sin(t * 0.17) * calm,
      altitude + (0.018 * Math.sin(t * 0.21) + 0.005 * Math.sin(t * 0.9) + my * 0.035) * calm,
      z,
    ];
    const heading = Math.atan2(ahead - valleyX(z), 2.2) * 0.85;
    // Leans into the bends of the river, like anything that flies.
    const bend = valleyX(z + 1.6) - 2 * valleyX(z + 0.8) + valleyX(z);
    const roll = (clamp(bend * 2.4, -0.09, 0.09) + mx * 0.025 + 0.008 * Math.sin(t * 0.33)) * calm;
    const yaw = (heading + 0.05 + narrow * 0.16) * (1 - tip) + mx * 0.045;
    const pitch = (0.13 - narrow * 0.10) * (1 - tip) - tip * 1.36 + my * 0.015;
    const tanY = 0.50;
    const tanX = tanY * aspect;
    const view = camera(eye, yaw, pitch, roll, tanX, tanY);

    const white = smooth(clamp01((scroll - 0.37) / (SWAP - 0.39))) * (1 - smooth(clamp01((scroll - SWAP - 0.01) / 0.10)));
    const sky = daylight(this.colours, uniforms['uClock'] as number);
    // Each landscape has its own air.
    const over = landAt(eye[0], z + 1.5);
    const haze = sky.uniforms['uHorizon'] as number[];
    sky.uniforms['uHorizon'] = haze.map((v, i) => v * (LANDS[over.a].haze[i] * (1 - over.f) + LANDS[over.b].haze[i] * over.f));
    const shared: Uniforms = {
      ...uniforms, ...sky.uniforms,
      uEye: eye, uResolution: [width, height], uViewProj: view.viewProj, uLens: [tanX, tanY],
      uMap: tip * tip * 0.8, uZ: this.z, uBasis: view.basis, uWhite: white, uRush: scroll * 7,
      uHeight: land.tex, uLight: light.tex, uLowMap: low.tex, uDice: this.dice!, uLands: this.lands!, uHomes: homes(z),
    };

    if (scroll > SWAP && this.day && this.lights) {
      post.begin(width, height);
      this.drawEarth({ ...shared, uGlobe: sky.globe }, scroll, aspect, t);
      if (white > 0.002) this.overlay(shared);
      post.end(null, 0, 1, haste);
      return;
    }
    if (white > 0.985) {
      // Nothing of the land shows through.
      post.begin(width, height);
      this.overlay(shared);
      post.end(null, 0, sky.uniforms['uNight'] as number, 0);
      return;
    }

    // What can be seen at all, in the water and above it.
    const { blocks } = this;
    const from = this.z - BEHIND - LIGHT_REACH, to = z + DEPTH;
    blocks.look(eye, view.viewProj, -1);
    const reflected = blocks.visible(DEPTH, from, to);

    const mirrorW = Math.max(1, width >> 1);
    const mirrorH = Math.max(1, height >> 1);
    let mirror = this.mirror;
    if (!mirror || mirror.w !== mirrorW || mirror.h !== mirrorH) {
      this.free(mirror);
      mirror = this.mirror = this.target(mirrorW, mirrorH, gl.R11F_G11F_B10F, false, true);
    }

    const backdrop = (flip: number) => {
      const b = view.basis;
      const p = this.use('sky', shared);
      p.set('uBasis', flip > 0 ? b : [b[0], -b[1], b[2], b[3], -b[4], b[5], b[6], -b[7], b[8]]);
      p.set('uStars', flip > 0 ? 1 : 0);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    // The water's picture first: the same land upside down, at half size.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, mirror.fbo);
    gl.viewport(0, 0, mirrorW, mirrorH);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.drawLand(shared, reflected, GROUND_MIRROR, -1);
    // From higher up the water shows sky, not shore.
    if (altitude < 1.2) {
      this.drawTrees(shared, reflected, -1);
      this.drawProps(shared, eye, -1);
    }
    backdrop(-1);

    post.begin(width, height);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    blocks.look(eye, view.viewProj, 1);
    const seen = blocks.visible(DEPTH, from, to);
    this.drawLand(shared, seen, this.small ? GROUND_SMALL : GROUND, 1);
    // All of it stays until the clouds close, only plainer.
    this.drawTrees(shared, seen, 1);
    this.drawNear(shared, seen);
    this.drawProps(shared, eye, 1);
    this.drawGrass(shared, seen);
    this.drawBirds(shared, altitude);
    this.use('water', shared).set('uMirror', mirror.tex);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    backdrop(1);
    if (altitude < 1.6) this.drawAir(shared, eye, clamp01((1.6 - altitude) / 0.9));
    if (altitude > 2.2) this.overlay(shared);

    const at = project(sky, view.basis, tanX, tanY);
    post.end(at && at[0] > -0.3 && at[0] < 1.3 && at[1] > -0.1 && at[1] < 1.4 ? at : null,
      Math.min(0.55, sky.lowStrength * 0.30) * (1 - tip), sky.uniforms['uNight'] as number, haste, {
        planes: view.planes,
        // On the near shore; from above, on the ground.
        focus: Math.max(1.7, altitude),
        fog: { ...shared, uMist: (sky.uniforms['uMist'] as number) * (1 - smooth(clamp01((altitude - 0.7) / 2.6))) },
      });
  }

  private use(name: string, shared: Uniforms): ShaderProgram {
    const p = this.programs[name];
    p.use();
    p.setAll(shared);
    return p;
  }

  private drawLand(shared: Uniforms, seen: Seen[], levels: number[][], flip: number): void {
    const { gl } = this;
    const p = this.use('land', shared);
    p.set('uFlip', flip);
    let from = 0;
    for (const [n, to] of levels) {
      // By the distance the vertex shader goes by, so neighbours agree where one level ends.
      const some = seen.filter((s) => s.level >= from && s.level < to);
      const count = this.batch(`land${n}${flip}`, keyOf(some), 1, () => corners(some));
      if (count) {
        p.set('uLevel', [n, BLOCK / n, from + (to - from) * 0.62, to]);
        gl.drawElementsInstanced(gl.TRIANGLES, n * n * 6, gl.UNSIGNED_SHORT, this.patches.get(n)!, count);
      }
      from = to;
    }
  }

  /** The forest where there are no branches to see: three skirts to a tree, and one further off. */
  private drawTrees(shared: Uniforms, seen: Seen[], flip: number): void {
    const { gl } = this;
    const near = flip > 0 && this.models ? NEAR : 0, middle = flip < 0 ? 2.6 : MIDDLE;
    const reach = flip < 0 ? 7 : DEPTH;
    const p = this.use('tree', shared);
    p.setAll({ uCell: BLOCK / this.cells, uFlip: flip, uReach: reach });
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    for (const [sides, tiers, from, to] of [[6, 3, near, middle], [4, 1, middle, 99]]) {
      const some = seen.filter((s) => s.block.trees.length && s.far > from * 0.8 - 0.3 && s.near < Math.min(to * 1.2 + 0.3, reach));
      const count = this.batch(`tree${sides}${flip}`, keyOf(some), 1, () => some.map((s) => s.block.trees));
      if (!count) continue;
      p.setAll({ uSides: new Int32Array([sides]), uRange: [from, to] });
      gl.drawArraysInstanced(gl.TRIANGLES, 0, sides * 3 * tiers, count);
    }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  }

  /** The trees close by, as models. */
  private drawNear(shared: Uniforms, seen: Seen[]): void {
    const { models, gl } = this;
    if (!models) return;
    const some = seen.filter((s) => s.near < NEAR * 1.2 + 0.3);
    const key = keyOf(some);
    const p = this.use('near', shared);
    p.set('uCell', BLOCK / this.cells);
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    TREE_MODELS.forEach((name, kind) => {
      p.setAll({ uSize: models.parts[name].scale, uRange: [0, NEAR] });
      models.drawKept(name, key, () => some.map((s) => s.block.kinds[kind] ?? NOTHING));
    });
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  }

  /** Houses with their jetties, boats, deer. */
  private drawProps(shared: Uniforms, eye: Vec3, flip: number): void {
    const { models, gl } = this;
    if (!models) return;
    const p = this.use('prop', shared);
    p.set('uFlip', flip);
    // Two levels of detail, one fading into the other.
    const put = (name: ModelName, what: number, size: number, away: number, place: number[], turn = 0) => {
      const plain = `${name}_low` as ModelName;
      const low = plain in models.parts ? clamp01((away / size / PLAINER - 1) / 0.15) : 0;
      for (const [part, fade] of [[name, clamp01(2 - 2 * low)], [plain, clamp01(2 * low)]] as const) {
        if (!fade) continue;
        p.setAll({ uWhat: new Int32Array([what]), uSize: size * models.parts[part].scale, uPlace: place, uTurn: turn, uFade: fade });
        models.draw(part);
      }
    };
    const back = Math.min(6, 0.4 + eye[1]);
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    for (let k = Math.floor((eye[2] - PLACE_FIRST - back) / PLACE); k <= (eye[2] - PLACE_FIRST + 10) / PLACE; k++) {
      const { kind, z, bank, seed } = place(k);
      const away = Math.hypot(z - eye[2], eye[1]);
      // Too small to see from there.
      if (away > (kind === 'deer' ? 5 : 12.5) || !this.placeInView(kind, z, bank)) continue;
      if (kind === 'house') {
        put('cabin', 0, SIZE.cabin, away, [z, bank, 0, seed]);
        put('jetty', 1, SIZE.jetty, away, [z - 0.07, bank, 0.006, seed]);
        put('boat', 2, SIZE.boat, away, [z - 0.07, bank, 0.006, seed], 1.35);
      } else if (kind === 'arch' || kind === 'torii') {
        put(kind, 6, SIZE[kind], away, [z, 0, 0, seed], kind === 'arch' ? 0.18 : 0);
      } else if (kind === 'floe') {
        // Well apart, and drifting.
        for (let i = 0; i < 5; i++) put('floe', 7, SIZE.floe * (1 - 0.13 * i), away, [z - 1.6 + i * 1.05, [0.05, -0.16, 0.20, -0.06, 0.14][i], 0, seed + i * 0.3], i * 1.3 + (shared['uTime'] as number) * 0.01);
      } else if (kind === 'boat') {
        put('boat', 3, SIZE.boat, away, [z + 0.1 * Math.sin((shared['uTime'] as number) * 0.02), bank, 0, seed], 1.2 + 0.3 * seed);
      } else {
        for (let i = 0; i < 3; i++) {
          put('deer', i === 1 ? 4 : 5, SIZE.deer * (i === 2 ? 0.72 : 1), away, [z + [0, 0.045, 0.075][i], bank, [0.007, 0.020, 0.010][i], seed + i * 0.37], [0.3, -0.5, 0.9][i]);
        }
      }
    }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  }

  /** Whether what stands there can be in view. It finds its own way to the shore, so that is allowed for. */
  private placeInView(kind: string, z: number, bank: number): boolean {
    const x = valleyX(z);
    if (kind === 'arch' || kind === 'torii') return this.blocks.sees(x - 1, 0, z - 0.4, x + 1, 1, z + 0.4);
    if (kind === 'floe') return this.blocks.sees(x - 0.6, 0, z - 2, x + 0.6, 0.4, z + 3);
    return this.blocks.sees(Math.min(x, x + bank * 1.3), 0, z - 0.3, Math.max(x, x + bank * 1.3), 0.4, z + 0.3);
  }

  private drawBirds(shared: Uniforms, altitude: number): void {
    const { models } = this;
    if (!models) return;
    const p = this.use('bird', shared);
    p.set('uGate', gate(this.z));
    for (const part of ['eagle', 'eagle_low'] as const) {
      // Those circling far off are specks, and from high enough they all are.
      const some = EAGLES.filter(([, flock]) => (flock === 1 || altitude > 4) === (part === 'eagle_low'));
      p.set('uSize', models.parts[part].scale);
      models.drawAt(part, some.flat());
    }
  }

  private drawGrass(shared: Uniforms, seen: Seen[]): void {
    const { gl, tufts } = this;
    const p = this.use('grass', shared);
    p.setAll({ uTuft: [tufts, BLOCK / tufts], uReach: GRASS_REACH });
    // Five blades to a tuft, then the two that are left further off.
    for (const [blades, from, to] of [[5, 0, GRASS_REACH * 0.5], [2, GRASS_REACH * 0.5, GRASS_REACH]]) {
      const some = seen.filter((s) => s.level >= from && s.level < to && s.block.high > -0.008 && s.block.low < 0.45);
      const count = this.batch(`grass${blades}`, keyOf(some), tufts * tufts, () => corners(some));
      if (count) gl.drawArraysInstanced(gl.TRIANGLES, 0, blades * 3, count * tufts * tufts);
    }
  }

  /** Smoke, mist over the river and the lights in the air: blended, so after everything solid. */
  private drawAir(shared: Uniforms, eye: Vec3, strength: number): void {
    const { gl } = this;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindVertexArray(this.vao);
    for (let k = Math.floor((eye[2] - PLACE_FIRST - 0.3) / PLACE); k <= (eye[2] - PLACE_FIRST + 5) / PLACE; k++) {
      const { kind, z, bank, seed } = place(k);
      if (kind !== 'house' || !this.placeInView(kind, z, bank)) continue;
      this.use('smoke', shared).setAll({ uPlace: [z, bank, 0, seed], uSize: SIZE.cabin });
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 14);
    }
    this.use('mist', shared);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, SCARVES);
    this.use('mote', shared);
    gl.drawArraysInstanced(gl.POINTS, 0, 1, Math.round(MOTES * strength));
    const at = landAt(eye[0], eye[2] + 0.8);
    for (const [land, part] of [[at.a, 1 - at.f], [at.b, at.f]]) {
      const { count, fall, size, from, to } = LANDS[land].flakes;
      const n = Math.round(count * part * strength);
      if (!n) continue;
      const tone = (k: number) => {
        const i = (land * TONES + k) * 4;
        return k < 0 ? shared['uSnow'] : srgbToLinear([this.tones[i] / 255, this.tones[i + 1] / 255, this.tones[i + 2] / 255]);
      };
      // Dust and snow are specks; leaves and petals tumble.
      this.use('flake', shared).setAll({ uFall: [fall, size, size > 1 ? 1 : 0], uFlakeA: tone(from), uFlakeB: tone(to) });
      gl.drawArraysInstanced(gl.POINTS, 0, 1, n);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  /** The cloud layer over whatever has been drawn. */
  private overlay(shared: Uniforms): void {
    const { gl } = this;
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.use('cloud', shared);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  private drawEarth(shared: Uniforms, scroll: number, aspect: number, t: number): void {
    const { gl } = this;
    const out = clamp01((scroll - SWAP) / (1 - SWAP));
    // Falls away quickly at first, then hangs there.
    const away = 1 - Math.pow(1 - out, 2.6);
    const lat = ((HOME.lat - 14 * away) * Math.PI) / 180;
    const lon = ((HOME.lon + 6 * away + (t - 60) * 0.05) * Math.PI) / 180;
    gl.disable(gl.DEPTH_TEST);
    this.use('earth', shared).setAll({
      uGround: this.day!,
      uCities: this.lights!,
      uDistance: 1.5 + 1.75 * away * (aspect < 1 ? 1.5 : 1),
      uShift: [aspect > 1 ? 0.24 * away : 0, 0],
      uCentre: [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)],
      uNorth: [-Math.sin(lat) * Math.sin(lon), Math.cos(lat), -Math.sin(lat) * Math.cos(lon)],
    });
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Models and the planet's pictures load once there is a valley to look at.
   * Without models the plain trees stand everywhere; without the pictures the
   * flight ends in the clouds.
   */
  /** Fetches the planet's pictures, which nobody needs until they fly up there. Once. */
  private loadEarth: (() => void) | null = null;

  private load(): void {
    // Raise v with a new file: browsers and Cloudflare keep the old one for hours.
    fetch('/stage/models.bin?v=2')
      .then((response) => (response.ok ? response.arrayBuffer() : null))
      .then((data) => { if (data && !this.disposed && !this.gl.isContextLost()) this.models = Models.parse(this.gl, data); })
      .catch((error) => console.warn('The valley has no models:', error));
    const load = async (url: string): Promise<WebGLTexture | null> => {
      const { gl } = this;
      const response = await fetch(url);
      if (!response.ok) return null;
      const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
      if (this.disposed || gl.isContextLost()) return null;
      const tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (this.aniso > 1) gl.texParameterf(gl.TEXTURE_2D, TEXTURE_MAX_ANISOTROPY, Math.min(8, this.aniso));
      image.close();
      return tex;
    };
    this.loadEarth = () => Promise.all([load('/stage/earth-day.webp'), load('/stage/earth-lights.webp')])
      .then(([day, lights]) => { this.day = day; this.lights = lights; })
      .catch(() => undefined);
  }

  dispose(): void {
    this.disposed = true;
    this.gl.deleteTexture(this.day);
    this.gl.deleteTexture(this.lights);
    for (const p of Object.values(this.programs)) p.dispose();
    this.free(this.base);
    this.free(this.exact);
    this.free(this.height);
    this.free(this.light);
    this.free(this.low);
    this.models?.dispose();
    this.post?.dispose();
    this.gl.deleteTexture(this.dice);
    this.gl.deleteTexture(this.lands);
    this.free(this.mirror);
    if (this.indices) this.gl.deleteBuffer(this.indices);
    this.free(this.relief);
    this.free(this.plants);
    for (const { vao, buffer } of this.batches.values()) { this.gl.deleteVertexArray(vao); this.gl.deleteBuffer(buffer); }
    for (const { buffer, sync } of this.surveys) { this.gl.deleteBuffer(buffer); this.gl.deleteSync(sync); }
    if (this.vao) this.gl.deleteVertexArray(this.vao);
  }
}

const NOTHING = new Float32Array(0);

/** One list out of many. */
function join(lists: Float32Array[]): Float32Array {
  const all = new Float32Array(lists.reduce((n, l) => n + l.length, 0));
  let at = 0;
  for (const l of lists) { all.set(l, at); at += l.length; }
  return all;
}

/** Where these blocks start. */
const corners = (seen: Seen[]) => seen.map((s) => new Float32Array([s.block.x, s.block.z]));

/** A number that changes when the blocks do. Ones without trees yet count as different ones. */
function keyOf(seen: Seen[]): number {
  let key = seen.length;
  for (const { block } of seen) key = (Math.imul(key, 31) + Math.round(block.x / BLOCK) * 7919 + Math.round(block.z / BLOCK) * 104729 + block.trees.length) | 0;
  return key;
}

/** What stands at place k along the river, and on which bank. */
function place(k: number) {
  const roll = (salt: number) => { const v = Math.sin(k * 127.1 + salt * 311.7) * 43758.5453; return v - Math.floor(v); };
  const z = PLACE_FIRST + k * PLACE + (k ? (roll(1) - 0.5) * 0.9 : 0);
  const part = PARTING[((k % 4) + 4) % 4];
  const kind = part === 'sight' ? SIGHTS[landAt(valleyX(z), z).a] : part;
  return { kind, z, bank: k === 0 || roll(2) > 0.5 ? 1 : -1, seed: roll(3) };
}

/** The next arch or gate across the river, and how high it stands. */
function gate(z: number): [number, number] {
  for (let k = Math.floor((z - PLACE_FIRST - 2) / PLACE); k <= (z - PLACE_FIRST + 10) / PLACE; k++) {
    const { kind, z: at } = place(k);
    if (at > z - 1.5 && (kind === 'arch' || kind === 'torii')) return [at, kind === 'arch' ? 0.92 : 0.60];
  }
  return [-100, 0];
}

/** The two houses nearest the camera, for the clearings round them. */
function homes(z: number): number[] {
  const first = Math.floor((z - PLACE_FIRST - 1) / (PLACE * 4)) * 4;
  const a = place(first), b = place(first + 4);
  return [a.z, a.bank, b.z, b.bank];
}

/** Where the low light stands on the screen, 0 to 1. */
function project(sky: Daylight, b: number[], tanX: number, tanY: number): [number, number] | null {
  const dot = (i: number) => b[i] * sky.low[0] + b[i + 1] * sky.low[1] + b[i + 2] * sky.low[2];
  const depth = dot(6);
  return depth > 0.1 ? [0.5 + (0.5 * dot(0)) / depth / tanX, 0.5 + (0.5 * dot(3)) / depth / tanY] : null;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);

/** Column-major view-projection, and the basis (right, up, forward) for the sky. */
function camera(eye: Vec3, yaw: number, pitch: number, roll: number, tanX: number, tanY: number) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const f: Vec3 = [sy * cp, sp, cy * cp];
  const r0: Vec3 = [cy, 0, -sy];
  const u0: Vec3 = [-sy * sp, cp, -cy * sp];
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const r = r0.map((v, i) => v * cr - u0[i] * sr) as Vec3;
  const u = u0.map((v, i) => v * cr + r0[i] * sr) as Vec3;
  const near = 0.02, far = 40;
  const dot = (a: Vec3) => a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2];
  const A = (far + near) / (far - near), B = (-2 * far * near) / (far - near);
  const sx = 1 / tanX, syy = 1 / tanY;
  const viewProj = [
    r[0] * sx, u[0] * syy, f[0] * A, f[0],
    r[1] * sx, u[1] * syy, f[1] * A, f[1],
    r[2] * sx, u[2] * syy, f[2] * A, f[2],
    -dot(r) * sx, -dot(u) * syy, -dot(f) * A + B, -dot(f),
  ];
  return { planes: [A, B] as [number, number], viewProj, basis: [...r, ...u, ...f] };
}
