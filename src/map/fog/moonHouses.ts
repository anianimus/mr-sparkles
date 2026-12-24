import { nightTheme, type Theme } from '../../theme';
import { EARTH_CIRCUMFERENCE_M as C, hex3, program, type Program } from '../gl';
import { Arena, MOON_CULL_PX, MoonPack, type MoonStats, viewFromMatrix } from './moonPack';
import {
  GLOW_EXTRA_PX, HALO_PX, LOOK_PX, MOON_EDGE_FLOATS, MOON_EDGE_FS, MOON_EDGE_VS, MOON_FILL_FS, MOON_FILL_VS,
  MOON_VERT_FLOATS, moonEdgePx,
} from './moonShape';
import { RIM_PX } from './shaders';

/**
 * The houses you have seen, drawn over the fog. Records stay in WM (float64); the float32 buffers
 * (relative to the fog origin) follow on the next draw, chunk by chunk (see MoonPack): a frame
 * draws only the chunks in view, new houses append to their chunk, removed ones (in bursts, while
 * walking) are zeroed in place and their chunk compacted now and then, and only what changed is
 * uploaded. An origin change repacks everything once.
 */
export class MoonHouses {
  private pack = new MoonPack();
  /** The view, WM, when read off the matrix. */
  private viewWM = new Float64Array(4);

  private gl: WebGL2RenderingContext | null = null;
  private progs: Record<'fill' | 'edge', Program> | null = null;
  private vaoFill: WebGLVertexArrayObject | null = null;
  private vaoEdge: WebGLVertexArrayObject | null = null;
  /**
   * GPU buffers of the vertex, index and wall arenas: their size (elements, as their arena's
   * array), and how far they may hold anything but zeros (past it they are as WebGL made them: 0).
   */
  private bufs: (WebGLBuffer | null)[] = [null, null, null];
  private gpuLen = new Float64Array(3);
  private gpuEnd = new Float64Array(3);
  private broken = false;
  private col: Record<'fill' | 'edge' | 'facade' | 'beam', [number, number, number]>;

  readonly stats: MoonStats = this.pack.stats;

  constructor(private theme: Theme = nightTheme) {
    const s = theme.seen;
    this.col = { fill: hex3(s.fill), edge: hex3(s.edge), facade: hex3(s.facade), beam: hex3(theme.fog.beam) };
  }

  /** A house you have seen: `coords` a closed lon/lat outer ring; it fades in from page time `tOn`. */
  add(house: { id: string; coords: ArrayLike<number>; holes?: ArrayLike<number>[] }, tOn: number): void {
    this.pack.add(house, tOn);
  }

  /** A seen house no longer drawn here (it got lit, and the fog draws it gold). */
  remove(id: string): void {
    this.pack.remove(id);
  }

  has(id: string): boolean {
    return this.pack.has(id);
  }

  clear(): void {
    this.pack.clear();
  }

  /** GL objects. Safe to call again: after release() (a lost context) it builds them anew. */
  init(gl: WebGL2RenderingContext): void {
    if (this.gl === gl && this.progs) return;
    this.release();
    this.progs = {
      fill: program(gl, MOON_FILL_VS, MOON_FILL_FS, ['a_pos', 'a_house']),
      edge: program(gl, MOON_EDGE_VS, MOON_EDGE_FS, ['a_corner', 'i_pa', 'i_bn', 'i_house']),
    };
    const vb = gl.createBuffer(), ib = gl.createBuffer(), eb = gl.createBuffer();
    this.bufs = [vb, ib, eb];

    this.vaoFill = gl.createVertexArray();
    gl.bindVertexArray(this.vaoFill);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    const vs = MOON_VERT_FLOATS * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, vs, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, vs, 8);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);

    this.vaoEdge = gl.createVertexArray();
    gl.bindVertexArray(this.vaoEdge);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // The wall attributes point at each run's first wall when it draws (WebGL2 has no base instance).
    gl.bindBuffer(gl.ARRAY_BUFFER, eb);
    const es = MOON_EDGE_FLOATS * 4;
    for (const [loc, size, off] of [[1, 4, 0], [2, 4, 16], [3, 2, 32]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, es, off);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
    this.gpuLen.fill(0);
    this.gpuEnd.fill(0);
    this.gl = gl;
  }

  /** Forget every GL object without deleting it (the context is gone); buffers upload again later. */
  release(): void {
    this.gl = null;
    this.progs = null;
    this.vaoFill = this.vaoEdge = null;
    this.bufs = [null, null, null];
    this.gpuLen.fill(0);
    this.gpuEnd.fill(0);
  }

  /**
   * Draw the seen houses in view on screen, after the fog composite, with blending already
   * ONE, ONE_MINUS_SRC_ALPHA (premultiplied) and the drawing buffer's viewport.
   *
   * - `matrix`: local units → clip (FogLayer frame().matrix);
   * - `ox, oy`: the fog origin, MapLibre mercator 0..1 (frame().o.ox / .oy);
   * - `time`: page seconds (pageTime()), the clock of add()'s `tOn`;
   * - `cssPxUnits`: local units per CSS px (frame().cssPxUnits); the zoom is read from it;
   * - `dpr`: device px per CSS px (frame().dpr);
   * - `mask`: the fog's half-resolution mask after shadows (B the whole cone, A the beam walls let
   *   through), drawn with the same matrix; null for no beam on roofs and no facade glow;
   * - `view`: optional, the view in WM [west, north, east, south]; read off `matrix` when absent.
   *
   * Disables face culling, uses texture unit 0 (left active, with nothing bound) and unbinds its
   * VAO; leaves blending as it is. With nothing in view it draws nothing and only unbinds its VAO.
   */
  draw(
    gl: WebGL2RenderingContext, matrix: Float32Array, ox: number, oy: number, time: number,
    cssPxUnits: number, dpr: number, mask: WebGLTexture | null, view?: ArrayLike<number>,
  ): void {
    const st = this.stats;
    st.visible = st.drawn = st.draws = st.uploaded = 0;
    if (!this.ensure(gl)) return;
    const pack = this.pack, oxWM = ox * C, oyWM = oy * C;
    pack.sync(oxWM, oyWM);
    if (!pack.chunks.length) return;
    // Upload what changed (the index buffer belongs to the fill VAO: bind it first).
    gl.bindVertexArray(this.vaoFill);
    this.upload(gl, gl.ARRAY_BUFFER, pack.verts, 0);
    this.upload(gl, gl.ELEMENT_ARRAY_BUFFER, pack.index, 1);
    this.upload(gl, gl.ARRAY_BUFFER, pack.edges, 2);
    pack.select(view ?? (viewFromMatrix(matrix, oxWM, oyWM, this.viewWM) ? this.viewWM : null), MOON_CULL_PX * cssPxUnits);
    if (!pack.nEdge) {
      gl.bindVertexArray(null);
      return;
    }
    const { fill, edge } = this.progs!;
    const s = this.theme.seen;
    // Windings vary (and the map flips y): nothing may be culled.
    gl.disable(gl.CULL_FACE);

    gl.useProgram(fill.p);
    gl.uniformMatrix4fv(fill.u.u_matrix, false, matrix);
    gl.uniform1f(fill.u.u_time, time);
    gl.uniform3fv(fill.u.u_fill, this.col.fill);
    gl.uniform1f(fill.u.u_alpha, s.fillOpacity);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mask);
    gl.uniform1i(fill.u.u_mask, 0);
    gl.uniform2f(fill.u.u_vp, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform3fv(fill.u.u_beam, this.col.beam);
    gl.uniform1f(fill.u.u_rimPx, RIM_PX * dpr);
    const fr = pack.fillRuns;
    for (let k = 0; k < pack.nFill; k += 2) gl.drawElements(gl.TRIANGLES, fr[k + 1], gl.UNSIGNED_INT, fr[k] * 4);

    const zoom = Math.log2(C / (512 * cssPxUnits));
    const width = moonEdgePx(zoom) * dpr;
    const glow = width + GLOW_EXTRA_PX * dpr;
    const halo = HALO_PX * dpr;
    gl.useProgram(edge.p);
    gl.bindVertexArray(this.vaoEdge);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mask);
    const u = edge.u;
    gl.uniform1i(u.u_mask, 0);
    gl.uniform1f(u.u_useMask, mask ? 1 : 0);
    gl.uniformMatrix4fv(u.u_matrix, false, matrix);
    gl.uniform1f(u.u_pxUnits, cssPxUnits / dpr);
    gl.uniform1f(u.u_inner, glow * 0.5 + 1);
    gl.uniform1f(u.u_outer, Math.max(glow * 0.5, halo) + 1);
    gl.uniform1f(u.u_lookPx, LOOK_PX * dpr);
    gl.uniform1f(u.u_time, time);
    gl.uniform1f(u.u_width, width);
    gl.uniform1f(u.u_glowWidth, glow);
    gl.uniform1f(u.u_halo, halo);
    gl.uniform3fv(u.u_edge, this.col.edge);
    gl.uniform1f(u.u_edgeAlpha, s.edgeOpacity);
    gl.uniform3fv(u.u_facade, this.col.facade);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[2]);
    const er = pack.edgeRuns, es = MOON_EDGE_FLOATS * 4;
    for (let k = 0; k < pack.nEdge; k += 2) {
      const at = er[k] * es;
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, es, at);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, es, at + 16);
      gl.vertexAttribPointer(3, 2, gl.FLOAT, false, es, at + 32);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, er[k + 1]);
    }
    st.draws = (pack.nFill + pack.nEdge) / 2;
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
  }

  /**
   * Send an arena's changes to its buffer k (bound to `target` here). The buffer is as big as
   * the arena's array and must match it everywhere a run may reach: a new one (WebGL zeroes it)
   * gets [0, end); a repack rewrites [0, end) and zeroes what it left past the end.
   */
  private upload(gl: WebGL2RenderingContext, target: number, a: Arena<Float32Array | Uint32Array>, k: number): void {
    const len = a.data.length;
    if (!a.whole && !a.nDirty && this.gpuLen[k] === len) return;
    gl.bindBuffer(target, this.bufs[k]);
    if (this.gpuLen[k] !== len) {
      gl.bufferData(target, len * 4, gl.DYNAMIC_DRAW);
      this.gpuLen[k] = len;
      this.gpuEnd[k] = 0;
      this.send(gl, target, a, 0, a.end);
      this.gpuEnd[k] = a.end;
    } else if (a.whole) {
      this.send(gl, target, a, 0, Math.max(a.end, this.gpuEnd[k]));
      this.gpuEnd[k] = a.end;
    } else {
      for (let j = 0; j < a.nDirty; j += 2) this.send(gl, target, a, a.dirty[j], a.dirty[j + 1]);
      this.gpuEnd[k] = Math.max(this.gpuEnd[k], a.end);
    }
    a.flushed();
  }

  private send(gl: WebGL2RenderingContext, target: number, a: Arena<Float32Array | Uint32Array>, lo: number, hi: number): void {
    if (hi <= lo) return;
    gl.bufferSubData(target, lo * 4, a.data, lo, hi - lo);
    this.stats.uploaded += (hi - lo) * 4;
  }

  private ensure(gl: WebGL2RenderingContext): boolean {
    if (this.broken || gl.isContextLost()) return false;
    if (this.gl === gl && this.progs) return true;
    try {
      this.init(gl);
      return true;
    } catch (err) {
      console.error('Mr. Sparkles: seen houses disabled', err);
      this.broken = true;
      return false;
    }
  }
}
