import React, { useEffect, useLayoutEffect, useRef } from 'react';
import type { BackdropTexture } from '../lib/backdrop';
import type { UnitRgb } from '../lib/color';
import {
  LIQUID_GLASS_FRAG,
  LIQUID_GLASS_UNIFORMS,
  LIQUID_GLASS_VERT,
  type LiquidGlassUniform,
} from '../lib/liquidGlassShader';

export interface LiquidGlassCanvasProps {
  className?: string;
  stageSize: number;
  slotCount: number;
  rotationOffsetDeg: number;
  outerR: number;
  innerR: number;
  hubR: number;
  gap: number;
  corner: number;
  /** Spring values indexed by slot order (padded to 8 for GLSL uniform array). */
  hover: number[];
  commit: number[];
  accents: UnitRgb[];
  hubActive: number;
  hubAccent: UnitRgb;
  open: number;
  glassOpacity: number;
  glassBlur?: number;
  refractionStrength?: number;
  rimIntensity?: number;
  tint: UnitRgb;
  ior?: number;
  visible?: boolean;
  backdrop: BackdropTexture | null;
  onUnsupported: (reason: string) => void;
}

interface GlState {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  texture: WebGLTexture;
  uniforms: Record<LiquidGlassUniform, WebGLUniformLocation | null>;
  hasTex: boolean;
  swizzle: boolean;
}

let cachedSupport: boolean | null = null;

export function supportsWebGL2(): boolean {
  if (cachedSupport !== null) return cachedSupport;
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    cachedSupport = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    cachedSupport = false;
  }
  return cachedSupport;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('createShader failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown compile error';
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

export function createLiquidGlassProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, LIQUID_GLASS_VERT);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, LIQUID_GLASS_FRAG);
  const program = gl.createProgram();
  if (!program) throw new Error('createProgram failed');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.bindAttribLocation(program, 0, 'aPos');
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'unknown link error';
    gl.deleteProgram(program);
    throw new Error(log);
  }
  return program;
}

export const LiquidGlassCanvas: React.FC<LiquidGlassCanvasProps> = (props) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<GlState | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const pixelSize = Math.max(1, Math.round(props.stageSize * dpr));

  const draw = () => {
    const st = glRef.current;
    const canvas = canvasRef.current;
    if (!st || !canvas) return;
    const p = propsRef.current;
    const { gl, uniforms: u } = st;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (p.visible === false || p.open <= 0.0005) return;
    gl.useProgram(st.program);
    gl.bindVertexArray(st.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, st.texture);

    const clampHover = (v: number) => Math.max(-0.2, Math.min(1.3, v));
    const paddedHover = Array.from({ length: 8 }, (_, i) => clampHover(p.hover[i] ?? 0));
    const paddedCommit = Array.from({ length: 8 }, (_, i) =>
      Math.max(0, Math.min(1.2, p.commit[i] ?? 0))
    );
    const paddedAccents: number[] = [];
    for (let i = 0; i < 8; i++) {
      const a = p.accents[i] ?? [1, 1, 1];
      paddedAccents.push(a[0], a[1], a[2]);
    }

    gl.uniform1i(u.uTex, 0);
    gl.uniform1f(u.uHasTex, st.hasTex ? 1 : 0);
    gl.uniform1f(u.uSwizzle, st.swizzle ? 1 : 0);
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uDpr, canvas.width / p.stageSize);
    gl.uniform1f(u.uStage, p.stageSize);
    gl.uniform1i(u.uSlotCount, Math.max(2, Math.min(8, p.slotCount)));
    gl.uniform1f(u.uRotationRad, (p.rotationOffsetDeg * Math.PI) / 180);
    gl.uniform1f(u.uOuterR, p.outerR);
    gl.uniform1f(u.uInnerR, p.innerR);
    gl.uniform1f(u.uHubR, p.hubR);
    gl.uniform1f(u.uGap, p.gap);
    gl.uniform1f(u.uCorner, p.corner);
    gl.uniform1fv(u.uHover, paddedHover);
    gl.uniform1fv(u.uCommit, paddedCommit);
    gl.uniform3fv(u.uAccent, paddedAccents);
    gl.uniform1f(u.uHubActive, clampHover(p.hubActive));
    gl.uniform3fv(u.uHubAccent, p.hubAccent);
    gl.uniform3fv(u.uTint, p.tint);
    gl.uniform1f(u.uTintAmt, Math.max(0.02, Math.min(0.68, (p.glassOpacity - 0.15) * 0.72)));
    gl.uniform1f(u.uIor, p.ior ?? 1.4);
    gl.uniform1f(u.uRefraction, Math.max(0, Math.min(2, p.refractionStrength ?? 1.0)));
    gl.uniform1f(u.uBlur, Math.max(0, Math.min(24, p.glassBlur ?? 4.0)));
    gl.uniform1f(u.uRimIntensity, Math.max(0, Math.min(2, p.rimIntensity ?? 1.0)));
    gl.uniform1f(u.uOpen, Math.max(0, p.open));

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // One-time GL setup
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      propsRef.current.onUnsupported('WebGL2 context unavailable');
      return;
    }

    let program: WebGLProgram;
    try {
      program = createLiquidGlassProgram(gl);
    } catch (err) {
      propsRef.current.onUnsupported(`Shader error: ${String(err)}`);
      return;
    }

    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    const texture = gl.createTexture();
    if (!vao || !buffer || !texture) {
      propsRef.current.onUnsupported('Failed to allocate GL resources');
      return;
    }

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

    const uniforms = {} as Record<LiquidGlassUniform, WebGLUniformLocation | null>;
    for (const name of LIQUID_GLASS_UNIFORMS) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }

    glRef.current = { gl, program, vao, buffer, texture, uniforms, hasTex: false, swizzle: false };

    const onLost = (e: Event) => {
      e.preventDefault();
      propsRef.current.onUnsupported('WebGL context lost');
    };
    canvas.addEventListener('webglcontextlost', onLost);

    uploadBackdrop(propsRef.current.backdrop);
    draw();

    return () => {
      canvas.removeEventListener('webglcontextlost', onLost);
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      glRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uploadBackdrop = (backdrop: BackdropTexture | null) => {
    const st = glRef.current;
    if (!st) return;
    const { gl } = st;
    gl.bindTexture(gl.TEXTURE_2D, st.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);

    const expectedLen = backdrop ? backdrop.width * backdrop.height * 4 : 0;
    if (backdrop?.pixels && expectedLen > 0 && backdrop.pixels.length >= expectedLen) {
      const slice =
        backdrop.pixels.length === expectedLen
          ? backdrop.pixels
          : backdrop.pixels.subarray(0, expectedLen);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        backdrop.width,
        backdrop.height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        slice
      );
      st.hasTex = true;
      st.swizzle = backdrop.format === 'bgra';
    } else if (backdrop?.source) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, backdrop.source);
      st.hasTex = true;
      st.swizzle = false;
    } else {
      st.hasTex = false;
    }
  };

  // Re-upload texture synchronously whenever a new backdrop arrives so frame 0 never flashes stale pixels.
  useLayoutEffect(() => {
    uploadBackdrop(props.backdrop);
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.backdrop]);

  // On-demand synchronous draw: keeps WebGL2 glass locked to the exact same paint frame as SVG icons.
  useLayoutEffect(() => {
    draw();
  });

  return (
    <canvas
      ref={canvasRef}
      className={props.className}
      width={pixelSize}
      height={pixelSize}
      style={{ width: props.stageSize, height: props.stageSize }}
      aria-hidden="true"
    />
  );
};
