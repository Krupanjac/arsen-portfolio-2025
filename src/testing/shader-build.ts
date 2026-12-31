const COMPLETION_STATUS_KHR = 0x91b1;

export interface FakeShaderBuild {
  /** null: no KHR_parallel_shader_compile. Otherwise whether a build is still running. */
  busy: boolean | null;
  /** Program queries that may block the main thread: everything but the completion poll. */
  readonly statusQueries: number[];
}

/**
 * Takes the driver's build time out of a test. Programs count as built at once; set `busy` to
 * pretend the driver builds them in the background. The shaders still compile for real.
 */
export function fakeShaderBuild(): FakeShaderBuild {
  const build: FakeShaderBuild = { busy: null, statusQueries: [] };
  const { getExtension, getProgramParameter } = WebGL2RenderingContext.prototype;
  spyOn(WebGL2RenderingContext.prototype, 'getExtension').and.callFake(function (
    this: WebGL2RenderingContext,
    name: string,
  ) {
    if (name !== 'KHR_parallel_shader_compile') return getExtension.call(this, name);
    return build.busy === null ? null : { COMPLETION_STATUS_KHR };
  } as never);
  spyOn(WebGL2RenderingContext.prototype, 'getProgramParameter').and.callFake(function (
    this: WebGL2RenderingContext,
    program: WebGLProgram,
    name: number,
  ) {
    if (name === COMPLETION_STATUS_KHR) return !build.busy;
    build.statusQueries.push(name);
    return getProgramParameter.call(this, program, name);
  });
  return build;
}
