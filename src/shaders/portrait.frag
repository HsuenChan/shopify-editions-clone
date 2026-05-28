uniform sampler2D uTexture;
uniform sampler2D uDisplacement;
uniform float uStrength;   // 0=still → 1=full scroll distortion
uniform float uTime;
uniform float uAlpha;
uniform vec2  uMouse;      // UV space mouse position
uniform float uMouseStr;   // mouse ripple strength (decays over time)

varying vec2 vUv;

void main() {
  // ── Displacement (scrolling animated noise) ──────────────────────────────
  vec2 dispUV = vUv + vec2(uTime * 0.022, uTime * 0.016);
  vec2 disp   = texture2D(uDisplacement, dispUV).rg;
  disp = disp * 2.0 - 1.0;

  float totalStr = uStrength * 0.085;
  vec2 distortedUV = vUv + disp * totalStr;

  // ── Mouse ripple (local distortion around cursor) ─────────────────────────
  float mDist = distance(vUv, uMouse);
  float ripple = (1.0 - smoothstep(0.0, 0.28, mDist)) * uMouseStr;
  vec2 mDir = normalize(vUv - uMouse + vec2(0.001));
  distortedUV += mDir * ripple * 0.045;

  // ── RGB chromatic aberration (scales with distortion) ────────────────────
  float ca = (uStrength * 0.018) + (uMouseStr * 0.012);
  float r  = texture2D(uTexture, distortedUV + vec2( ca,  0.0)).r;
  float g  = texture2D(uTexture, distortedUV              ).g;
  float b  = texture2D(uTexture, distortedUV + vec2(-ca,  0.0)).b;

  // ── Oval vignette — soft fade at edges only ───────────────────────────────
  vec2 c    = vUv - 0.5;
  float d   = length(c * vec2(0.82, 1.0));
  float fade = 1.0 - smoothstep(0.40, 0.62, d * 1.55);

  // ── Rembrandt colour grading ──────────────────────────────────────────────
  vec3 col  = vec3(r, g, b);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(lum), 0.14);        // slight desaturation
  col *= vec3(1.10, 0.97, 0.82);          // warm amber tint
  col  = (col - 0.5) * 1.12 + 0.5;       // contrast
  col  = clamp(col, 0.0, 1.0);

  gl_FragColor = vec4(col, fade * uAlpha);
}
