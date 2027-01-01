/**
 * Shader compilation with error reporting that points at the offending line.
 *
 * GLSL compile logs give you "0:47(3): error: …" and nothing else; when a
 * shader is authored as a TS template string that line number is useless on
 * its own, so we splice the source back in around the failure.
 */

export class ShaderCompileError extends Error {
  constructor(
    message: string,
    readonly stage: 'vertex' | 'fragment' | 'link',
    readonly log: string,
    readonly annotated: string,
  ) {
    super(message);
    this.name = 'ShaderCompileError';
  }
}

const LINE_REF = /(?:^|\s)(\d+):(\d+)\(\d+\)|ERROR:\s*(\d+):(\d+)/;

function annotate(source: string, log: string, context = 4): string {
  const lines = source.split('\n');
  const match = LINE_REF.exec(log);
  const lineNo = match ? Number(match[2] ?? match[4]) : NaN;
  if (!Number.isFinite(lineNo) || lineNo < 1) {
    return lines.map((l, i) => `${String(i + 1).padStart(4)} | ${l}`).join('\n');
  }
  const from = Math.max(0, lineNo - 1 - context);
  const to = Math.min(lines.length, lineNo + context);
  return lines
    .slice(from, to)
    .map((l, i) => {
      const n = from + i + 1;
      const marker = n === lineNo ? '>' : ' ';
      return `${marker} ${String(n).padStart(4)} | ${l}`;
    })
    .join('\n');
}

function startStage(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
  stage: 'vertex' | 'fragment',
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new ShaderCompileError('createShader returned null', stage, '', '');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/**
 * A program the driver is still building.
 *
 * Asking for COMPILE_STATUS or LINK_STATUS blocks the main thread until the
 * driver is done, and for the terrain shader that is one long freeze: 0.6 s on
 * a desktop, over 2 s on a phone, right while the page is trying to show its
 * first text. With KHR_parallel_shader_compile the driver works on its own
 * threads and `ready` can be polled for free, so start the build, keep polling,
 * and call finish() once it is done. Without the extension `ready` is always
 * true and finish() blocks, as it always had to.
 */
export class PendingShaderProgram {
  private readonly program: WebGLProgram;
  private readonly vs: WebGLShader;
  private readonly fs: WebGLShader;
  private readonly parallel: { COMPLETION_STATUS_KHR: number } | null;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly vertexSource: string,
    private readonly fragmentSource: string,
  ) {
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.vs = startStage(gl, gl.VERTEX_SHADER, vertexSource, 'vertex');
    this.fs = startStage(gl, gl.FRAGMENT_SHADER, fragmentSource, 'fragment');
    const program = gl.createProgram();
    if (!program) throw new ShaderCompileError('createProgram returned null', 'link', '', '');
    gl.attachShader(program, this.vs);
    gl.attachShader(program, this.fs);
    gl.linkProgram(program);
    this.program = program;
  }

  /** True once finish() will not block. */
  get ready(): boolean {
    if (!this.parallel) return true;
    return !!this.gl.getProgramParameter(this.program, this.parallel.COMPLETION_STATUS_KHR);
  }

  /** The linked program; throws ShaderCompileError with the annotated source when it failed. */
  finish(): ShaderProgram {
    const { gl, program, vs, fs } = this;
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
      // Shader objects are refcounted by the program; drop our reference now.
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return new ShaderProgram(gl, program);
    }
    // Only a failed link is worth asking the stages about.
    const error =
      this.stageError(vs, 'vertex', this.vertexSource) ??
      this.stageError(fs, 'fragment', this.fragmentSource) ??
      this.linkError();
    this.dispose();
    throw error;
  }

  private stageError(
    shader: WebGLShader,
    stage: 'vertex' | 'fragment',
    source: string,
  ): ShaderCompileError | null {
    const { gl } = this;
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
    const log = gl.getShaderInfoLog(shader) ?? '';
    return new ShaderCompileError(
      `${stage} shader failed to compile: ${log.split('\n')[0]}`,
      stage,
      log,
      annotate(source, log),
    );
  }

  private linkError(): ShaderCompileError {
    const log = this.gl.getProgramInfoLog(this.program) ?? '';
    return new ShaderCompileError(`program failed to link: ${log}`, 'link', log, '');
  }

  dispose(): void {
    this.gl.deleteShader(this.vs);
    this.gl.deleteShader(this.fs);
    this.gl.deleteProgram(this.program);
  }
}

export type UniformValue =
  | number
  | readonly number[]
  | Float32Array
  | Int32Array
  | WebGLTexture;

interface Slot { loc: WebGLUniformLocation; last: number | Float32Array | Int32Array | null }

/**
 * A linked program and the uniforms it really has. Built by PendingShaderProgram.
 *
 * They are all looked up at once, right after linking: a lookup waits for
 * whatever the GPU has been given by then. What a uniform was last set to is
 * remembered, so values that did not change cost a comparison and no call.
 */
export class ShaderProgram {
  private readonly slots = new Map<string, Slot>();
  private textureUnit = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly program: WebGLProgram,
  ) {
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const name = gl.getActiveUniform(program, i)?.name.replace(/\[0\]$/, '');
      const loc = name && gl.getUniformLocation(program, name);
      if (name && loc) this.slots.set(name, { loc, last: null });
    }
  }

  use(): void {
    this.gl.useProgram(this.program);
    this.textureUnit = 0;
  }

  set(name: string, value: UniformValue): void {
    const gl = this.gl;
    const slot = this.slots.get(name);
    // Unused uniforms get optimised out — silently ignoring them keeps callers
    // free to pass a superset of what a given shader consumes.
    if (!slot) return;
    const { loc, last } = slot;

    if (typeof value === 'number') {
      if (last === value) return;
      slot.last = value;
      gl.uniform1f(loc, value);
      return;
    }
    if (value instanceof WebGLTexture) {
      const unit = this.textureUnit++;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, value);
      if (last === unit) return;
      slot.last = unit;
      gl.uniform1i(loc, unit);
      return;
    }
    const given = value as ArrayLike<number>;
    const whole = value instanceof Int32Array;
    let kept: Float32Array | Int32Array;
    if (last !== null && typeof last !== 'number' && last.length === given.length && last instanceof Int32Array === whole) {
      kept = last;
      let same = true;
      for (let i = 0; i < given.length; i++) {
        const before = kept[i];
        kept[i] = given[i];
        if (kept[i] !== before) same = false;
      }
      if (same) return;
    } else {
      slot.last = kept = whole ? new Int32Array(given) : new Float32Array(given);
    }
    if (kept instanceof Int32Array) {
      switch (kept.length) {
        case 1: gl.uniform1iv(loc, kept); return;
        case 2: gl.uniform2iv(loc, kept); return;
        case 3: gl.uniform3iv(loc, kept); return;
        default: gl.uniform4iv(loc, kept); return;
      }
    }
    switch (kept.length) {
      case 2: gl.uniform2fv(loc, kept); return;
      case 3: gl.uniform3fv(loc, kept); return;
      case 4: gl.uniform4fv(loc, kept); return;
      case 9: gl.uniformMatrix3fv(loc, false, kept); return;
      case 16: gl.uniformMatrix4fv(loc, false, kept); return;
      default: gl.uniform1fv(loc, kept);
    }
  }

  setAll(uniforms: Record<string, UniformValue>): void {
    for (const name of this.slots.keys()) {
      const value = uniforms[name];
      if (value !== undefined) this.set(name, value);
    }
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.slots.clear();
  }
}

/**
 * Differences below this (relative above 1) are not worth a frame: far under
 * one 8-bit colour step, or a tenth of a pixel of a 1000px viewport.
 */
const UNIFORM_EPSILON = 1e-4;

function near(a: number, b: number): boolean {
  if (a === b) return true;
  // NaN on both sides counts as unchanged; otherwise it would redraw forever.
  if (a !== a && b !== b) return true;
  return Math.abs(a - b) <= UNIFORM_EPSILON * Math.max(1, Math.abs(a), Math.abs(b));
}

function asNumbers(value: UniformValue): ArrayLike<number> | null {
  return Array.isArray(value) || ArrayBuffer.isView(value) ? (value as ArrayLike<number>) : null;
}

/**
 * The uniform values of the last frame drawn, for on-demand rendering: a frame
 * whose provider returns what is already on screen can be skipped.
 *
 * Values are copied, not referenced. Providers commonly mutate one array in
 * place from frame to frame, and a stored reference would always compare
 * equal to itself. Numbers and number arrays compare element-wise within
 * UNIFORM_EPSILON, so an exponential smoother's endless last-digit tail does
 * not keep the GPU awake; textures compare by identity.
 */
export class UniformSnapshot {
  private readonly values = new Map<string, number | Float64Array | UniformValue>();
  private captured = false;

  /** True when `uniforms` would draw the same frame as the captured one. */
  matches(uniforms: Record<string, UniformValue>): boolean {
    if (!this.captured) return false;
    let count = 0;
    for (const key in uniforms) {
      count++;
      if (!this.values.has(key)) return false;
      const previous = this.values.get(key);
      const next = uniforms[key];
      if (typeof next === 'number') {
        if (typeof previous !== 'number' || !near(previous, next)) return false;
        continue;
      }
      const numbers = asNumbers(next);
      if (numbers) {
        if (!(previous instanceof Float64Array) || previous.length !== numbers.length) return false;
        for (let i = 0; i < numbers.length; i++) {
          if (!near(previous[i], numbers[i])) return false;
        }
        continue;
      }
      if (previous !== next) return false;
    }
    return count === this.values.size;
  }

  capture(uniforms: Record<string, UniformValue>): void {
    for (const key of Array.from(this.values.keys())) {
      if (!(key in uniforms)) this.values.delete(key);
    }
    for (const key in uniforms) {
      const value = uniforms[key];
      const numbers = typeof value === 'number' ? null : asNumbers(value);
      if (!numbers) {
        this.values.set(key, value);
        continue;
      }
      const previous = this.values.get(key);
      const copy =
        previous instanceof Float64Array && previous.length === numbers.length
          ? previous
          : new Float64Array(numbers.length);
      copy.set(numbers);
      this.values.set(key, copy);
    }
    this.captured = true;
  }

  clear(): void {
    this.values.clear();
    this.captured = false;
  }
}
