/**
 * The modelled things along the river: public/stage/models.bin, made in Blender
 * by scripts/models/build.py, which also describes the format.
 */
interface Part { scale: number; first: number; vertices: number; offset: number; count: number }
export type ModelName = 'conifer' | 'spruce' | 'birch' | 'boulder' | 'cabin' | 'jetty' | 'boat' | 'deer'
  | 'cherry' | 'cactus' | 'arch' | 'torii' | 'floe' | 'eagle'
  | 'cabin_low' | 'jetty_low' | 'boat_low' | 'deer_low' | 'eagle_low';
const STRIDE = 16;

export class Models {
  readonly vao: WebGLVertexArrayObject | null;
  private readonly buffers: (WebGLBuffer | null)[] = [];
  private readonly cells: WebGLBuffer | null;
  /** Instances that stay from frame to frame, one buffer for each model. */
  private readonly kept = new Map<ModelName, { buffer: WebGLBuffer | null; count: number; key: number }>();

  private constructor(private readonly gl: WebGL2RenderingContext, readonly parts: Record<ModelName, Part>, data: ArrayBuffer, vertexAt: number, indexAt: number) {
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const vertices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(data, vertexAt, indexAt - vertexAt), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.SHORT, true, STRIDE, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.BYTE, true, STRIDE, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, false, STRIDE, 12);
    const indices = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(data, indexAt), gl.STATIC_DRAW);
    // Which cell of the forest each instance stands in.
    this.cells = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cells);
    gl.bufferData(gl.ARRAY_BUFFER, 8, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(3, 1);
    gl.bindVertexArray(null);
    this.buffers.push(vertices, indices, this.cells);
  }

  static parse(gl: WebGL2RenderingContext, data: ArrayBuffer): Models {
    const size = new DataView(data).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size)));
    return new Models(gl, head.models, data, 4 + size, 4 + size + head.vertexBytes);
  }

  draw(name: ModelName): void {
    const { gl } = this;
    const part = this.parts[name];
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_SHORT, part.offset);
  }

  drawAt(name: ModelName, cells: number[]): void {
    if (!cells.length) return;
    const { gl } = this;
    const part = this.parts[name];
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cells);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cells), gl.STREAM_DRAW);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 0, 0);
    gl.drawElementsInstanced(gl.TRIANGLES, part.count, gl.UNSIGNED_SHORT, part.offset, cells.length / 2);
  }

  /** Draws the model at the cells of these lists, which are asked for only when the key has changed. */
  drawKept(name: ModelName, key: number, lists: () => Float32Array[]): void {
    const { gl } = this;
    let kept = this.kept.get(name);
    if (!kept) {
      kept = { buffer: gl.createBuffer(), count: 0, key: NaN };
      this.kept.set(name, kept);
      this.buffers.push(kept.buffer);
    }
    if (kept.key !== key) {
      const cells = lists();
      kept.key = key;
      const all = new Float32Array(cells.reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of cells) { all.set(c, at); at += c.length; }
      gl.bindBuffer(gl.ARRAY_BUFFER, kept.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, all, gl.DYNAMIC_DRAW);
      kept.count = all.length / 2;
    }
    if (!kept.count) return;
    const part = this.parts[name];
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, kept.buffer);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 0, 0);
    gl.drawElementsInstanced(gl.TRIANGLES, part.count, gl.UNSIGNED_SHORT, part.offset, kept.count);
  }

  dispose(): void {
    for (const b of this.buffers) this.gl.deleteBuffer(b);
    this.gl.deleteVertexArray(this.vao);
  }
}
