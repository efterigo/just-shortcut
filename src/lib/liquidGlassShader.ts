/**
 * Optical Liquid Glass — Dynamic N-Slice (2..8) WebGL2 Shaders.
 *
 * Evaluates N rounded annular sectors (centered at `uRotationRad + i * 2π/N - π/2`) + center
 * hub lens via an analytic signed-distance field per pixel. Supports real-time Snell refraction,
 * RGB chromatic dispersion, frosted blur, specular rim intensity, and monochrome surface tint.
 */

export const LIQUID_GLASS_VERT = /* glsl */ `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const LIQUID_GLASS_FRAG = /* glsl */ `#version 300 es
precision highp float;

uniform sampler2D uTex;
uniform float uHasTex;
uniform float uSwizzle;        // 1.0 => texture bytes are BGRA (Win32 DIB)
uniform vec2  uRes;            // canvas size in device px
uniform float uDpr;            // device px per CSS px
uniform float uStage;          // stage size in CSS px
uniform int   uSlotCount;      // 2..8
uniform float uRotationRad;    // clockwise offset in radians (0 => slot 0 straight Up)
uniform float uOuterR;
uniform float uInnerR;
uniform float uHubR;
uniform float uGap;
uniform float uCorner;
uniform float uHover[8];
uniform float uCommit[8];
uniform vec3  uAccent[8];
uniform float uHubActive;
uniform vec3  uHubAccent;
uniform vec3  uTint;
uniform float uTintAmt;
uniform float uIor;
uniform float uRefraction;     // 0.0..2.0
uniform float uBlur;           // 0.0..24.0
uniform float uRimIntensity;   // 0.0..2.0
uniform float uOpen;

out vec4 outColor;

const float PI = 3.14159265359;
const float TWO_PI = 6.28318530718;
const float HALF_PI = 1.57079632679;

float sliceMidRad(int idx) {
  float n = max(float(uSlotCount), 2.0);
  return uRotationRad + (float(idx) * TWO_PI / n) - HALF_PI;
}

// Analytic signed distance to a rounded annular sector centered along angle midRad
// with half-aperture halfAngle = PI / N and parallel gap spacing uGap.
float sdSectorLocal(vec2 pl, float midRad, float halfAngle) {
  float c = cos(midRad);
  float s = sin(midRad);
  float lx = pl.x * c + pl.y * s;
  float ly = abs(-pl.x * s + pl.y * c);

  float midR  = 0.5 * (uInnerR + uOuterR);
  float halfW = 0.5 * (uOuterR - uInnerR);
  float dRing = abs(length(vec2(lx, ly)) - midR) - halfW;

  float halfGap = 0.5 * uGap;
  // Outward normal of the upper boundary ray (cos(halfAngle), sin(halfAngle))
  vec2 nSide = vec2(-sin(halfAngle), cos(halfAngle));
  float dSide = dot(vec2(lx, ly), nSide) + halfGap;

  float maxChord = max(uInnerR * sin(halfAngle) - halfGap - 1.0, 2.0);
  float r = min(uCorner, min(halfW * 0.62, maxChord * 0.85));
  vec2 u = max(vec2(dRing + r, dSide + r), 0.0);
  return min(-r, max(dRing, dSide)) + length(u);
}

float sliceDist(vec2 p, int idx) {
  float n = max(float(uSlotCount), 2.0);
  float halfAngle = PI / n;
  float midRad = sliceMidRad(idx);
  float h = uHover[idx];
  float sc = 1.0 + 0.045 * h;
  vec2 dir = vec2(cos(midRad), sin(midRad));
  vec2 off = dir * 4.5 * h;
  vec2 pl = (p - off) / sc;
  return sdSectorLocal(pl, midRad, halfAngle) * sc;
}

float hubDist(vec2 p) {
  return length(p) - uHubR * (1.0 + 0.035 * uHubActive);
}

float sceneDist(vec2 p) {
  float d = hubDist(p);
  for (int i = 0; i < 8; i++) {
    if (i >= uSlotCount) break;
    d = min(d, sliceDist(p, i));
  }
  return d;
}

vec3 sampleRaw(vec2 pCss) {
  vec2 uv = clamp((pCss + 0.5 * uStage) / uStage, vec2(0.0005), vec2(0.9995));
  vec4 c = texture(uTex, uv);
  return mix(c.rgb, c.bgr, uSwizzle);
}

vec3 sampleBackdrop(vec2 pCss) {
  if (uBlur <= 0.15) {
    return sampleRaw(pCss);
  }
  float r = uBlur * 0.45;
  vec3 acc = sampleRaw(pCss) * 0.24;
  acc += sampleRaw(pCss + vec2( r,  0.0)) * 0.11;
  acc += sampleRaw(pCss + vec2(-r,  0.0)) * 0.11;
  acc += sampleRaw(pCss + vec2( 0.0,  r)) * 0.11;
  acc += sampleRaw(pCss + vec2( 0.0, -r)) * 0.11;
  float rd = r * 0.72;
  acc += sampleRaw(pCss + vec2( rd,  rd)) * 0.08;
  acc += sampleRaw(pCss + vec2(-rd,  rd)) * 0.08;
  acc += sampleRaw(pCss + vec2( rd, -rd)) * 0.08;
  acc += sampleRaw(pCss + vec2(-rd, -rd)) * 0.08;
  return acc;
}

vec2 refractOffset(vec3 N, float ior, float thickness) {
  vec3 r = refract(vec3(0.0, 0.0, -1.0), N, 1.0 / ior);
  return r.xy / max(-r.z, 0.2) * thickness;
}

void main() {
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  vec2 pScreen = frag - 0.5 * uStage;

  float openScale = 0.74 + 0.26 * uOpen;
  float openAlpha = clamp(uOpen * 1.35, 0.0, 1.0);
  vec2 p = pScreen / openScale;

  // Find closest dynamic slice (O(1) sector estimate + adjacent checks for hover bounce)
  int nInt = max(uSlotCount, 2);
  float nF = float(nInt);
  float sliceRad = TWO_PI / nF;
  float thetaCw = mod(atan(p.y, p.x) + HALF_PI, TWO_PI);
  float shifted = mod(thetaCw - uRotationRad + sliceRad * 0.5, TWO_PI);
  int estIdx = int(floor(shifted / sliceRad));
  estIdx = estIdx - (estIdx / nInt) * nInt;

  int prevIdx = (estIdx + nInt - 1) - ((estIdx + nInt - 1) / nInt) * nInt;
  int nextIdx = (estIdx + 1) - ((estIdx + 1) / nInt) * nInt;

  int qi = estIdx;
  float dQ = sliceDist(p, estIdx);
  float dPrev = sliceDist(p, prevIdx);
  if (dPrev < dQ) {
    dQ = dPrev;
    qi = prevIdx;
  }
  float dNext = sliceDist(p, nextIdx);
  if (dNext < dQ) {
    dQ = dNext;
    qi = nextIdx;
  }

  float dH = hubDist(p);
  bool isHub = dH < dQ;
  float d = (isHub ? dH : dQ) * openScale;

  // ---- outside: soft drop shadow + crisp dark hairline
  float dShadow = sceneDist((pScreen - vec2(0.0, 7.0)) / openScale) * openScale;
  float shadowA = (1.0 - smoothstep(-4.0, 20.0, dShadow)) * 0.26;
  float hair = (1.0 - smoothstep(0.0, 1.1, abs(d - 0.55))) * 0.34;
  float cov = clamp(0.5 - d * uDpr, 0.0, 1.0);

  if (cov <= 0.0) {
    outColor = vec4(0.0, 0.0, 0.0, max(shadowA, hair) * openAlpha);
    return;
  }

  // ---- surface normal (outward, 2D)
  vec2 grad;
  if (isHub) {
    grad = normalize(p + vec2(1e-4));
  } else {
    float e = 0.6;
    grad = vec2(
      sliceDist(p + vec2(e, 0.0), qi) - sliceDist(p - vec2(e, 0.0), qi),
      sliceDist(p + vec2(0.0, e), qi) - sliceDist(p - vec2(0.0, e), qi)
    );
    grad = length(grad) > 1e-5 ? normalize(grad) : vec2(0.0);
  }

  float hov    = isHub ? uHubActive : uHover[qi];
  float commit = isHub ? 0.0 : uCommit[qi];
  vec3  acc    = isHub ? uHubAccent : uAccent[qi];

  // ---- convex circular bevel profile + subtle dome curvature
  float bevel = isHub ? 15.0 : 20.0;
  float t = clamp(max(-d, 0.0) / bevel, 0.0, 1.0);
  float s = min(1.0 - t, 0.988);
  float bevelSlope = s / sqrt(1.0 - s * s);
  bevelSlope *= 0.96 + 0.52 * hov;

  vec2 domeDir = vec2(0.0);
  float domeSlope = 0.0;
  if (isHub) {
    vec2 hVec = p / max(uHubR, 1.0);
    float hr = clamp(length(hVec), 0.0, 0.98);
    domeDir = hr > 1e-4 ? hVec / hr : vec2(0.0);
    domeSlope = hr * 0.22 * (1.0 + 0.3 * hov);
  } else {
    float midR = 0.5 * (uInnerR + uOuterR);
    float halfW = max(0.5 * (uOuterR - uInnerR), 1.0);
    float radialOff = (length(p) - midR) / halfW;
    domeDir = length(p) > 1e-4 ? normalize(p) : vec2(0.0);
    domeSlope = radialOff * 0.14 * (1.0 + 0.35 * hov);
  }

  vec3 N = normalize(vec3(grad * bevelSlope + domeDir * domeSlope, 1.0));

  // ---- magnifying lens + Snell refraction scaled by uRefraction
  vec2 lc = vec2(0.0);
  if (!isHub) {
    float midR = 0.5 * (uInnerR + uOuterR);
    float hq = uHover[qi];
    float mRad = sliceMidRad(qi);
    vec2 dir = vec2(cos(mRad), sin(mRad));
    lc = dir * (midR * (1.0 + 0.045 * hq) + 4.5 * hq);
  }
  lc *= openScale;
  float mag = 1.0 + ((isHub ? 0.10 : 0.07) + 0.055 * hov) * uRefraction;
  vec2 base = lc + (pScreen - lc) / mag;

  float thickness = (isHub ? 32.0 : 42.0) * (1.0 + 0.38 * hov) * uRefraction;
  float edgeMask = smoothstep(0.08, 0.88, s);
  float disp = (0.068 + 0.048 * hov) * edgeMask * min(uRefraction, 1.5);
  vec2 oR = refractOffset(N, max(1.04, uIor - disp * 1.15), thickness);
  vec2 oG = refractOffset(N, max(1.04, uIor), thickness);
  vec2 oB = refractOffset(N, max(1.04, uIor + disp * 1.45), thickness);

  vec3 col;
  float bodyAlpha = 1.0;
  if (uHasTex > 0.5) {
    col.r = sampleBackdrop(base + oR).r;
    col.g = sampleBackdrop(base + oG).g;
    col.b = sampleBackdrop(base + oB).b;
  } else {
    col = mix(vec3(0.10, 0.10, 0.12), vec3(0.32, 0.32, 0.36), clamp(0.5 - pScreen.y / uStage, 0.0, 1.0));
    bodyAlpha = 0.58;
  }

  // ---- crystal body + user monochrome tint
  col = mix(col, vec3(1.0), 0.02 + 0.04 * hov);
  col = mix(col, uTint, uTintAmt);

  if (isHub) {
    float core = 1.0 - smoothstep(0.0, uHubR * 0.88, length(pScreen));
    col = mix(col, uTint * 0.45, core * (0.36 + 0.14 * hov));
  }

  // ---- lighting (crisp top-left key light scaled by uRimIntensity)
  vec2 L = normalize(vec2(-0.62, -0.78));
  float facing = dot(grad, L);

  col *= 1.0 - 0.18 * s * s * max(-facing, 0.0);
  col += acc * pow(s, 2.0) * (0.04 + 0.28 * hov) * uRimIntensity;

  float spec = pow(max(facing, 0.0), 2.4) * smoothstep(0.42, 1.0, s);
  float rimLine = 1.0 - smoothstep(0.0, 1.35, abs(d + 1.0));
  col += vec3(spec * (0.58 + 0.50 * hov) * 0.68 * uRimIntensity);
  col += vec3(rimLine * (0.18 + 0.78 * pow(max(facing, 0.0), 1.4)) * (0.82 + 0.34 * hov) * uRimIntensity);
  col += vec3(pow(max(-facing, 0.0), 3.6) * smoothstep(0.68, 1.0, s) * 0.20 * uRimIntensity);

  col += (acc * 0.28 + 0.16) * commit;
  col = clamp(col, 0.0, 1.0);

  // ---- premultiplied composite
  vec4 glass = vec4(col * bodyAlpha, bodyAlpha) * cov;
  float outsideA = max(shadowA, hair) * (1.0 - cov);
  outColor = (glass + vec4(0.0, 0.0, 0.0, outsideA)) * openAlpha;
}
`;

export const LIQUID_GLASS_UNIFORMS = [
  'uTex',
  'uHasTex',
  'uSwizzle',
  'uRes',
  'uDpr',
  'uStage',
  'uSlotCount',
  'uRotationRad',
  'uOuterR',
  'uInnerR',
  'uHubR',
  'uGap',
  'uCorner',
  'uHover',
  'uCommit',
  'uAccent',
  'uHubActive',
  'uHubAccent',
  'uTint',
  'uTintAmt',
  'uIor',
  'uRefraction',
  'uBlur',
  'uRimIntensity',
  'uOpen',
] as const;

export type LiquidGlassUniform = (typeof LIQUID_GLASS_UNIFORMS)[number];
