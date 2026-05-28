uniform float uTime;
uniform vec3 uColor;
uniform float uIntensity;

varying vec2 vUv;

void main() {
  vec2 center = vec2(0.5, 0.5);
  float dist = distance(vUv, center);

  // Pulsing glow
  float pulse = 0.85 + 0.15 * sin(uTime * 1.2);
  float glow = (1.0 - smoothstep(0.0, 0.5, dist)) * pulse * uIntensity;

  // Inner bright core
  float core = (1.0 - smoothstep(0.0, 0.15, dist)) * 0.5;

  gl_FragColor = vec4(uColor, (glow + core) * 0.85);
}
