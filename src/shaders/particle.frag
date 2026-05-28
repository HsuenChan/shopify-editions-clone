varying float vAlpha;

void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float d = length(uv);
  if (d > 0.5) discard;

  // Bright centre star with soft falloff
  float core = 1.0 - smoothstep(0.0, 0.18, d);
  float glow = 1.0 - smoothstep(0.0, 0.5, d);

  vec3 gold = mix(vec3(0.95, 0.78, 0.30), vec3(1.0, 1.0, 0.85), core);
  float alpha = (core * 0.9 + glow * 0.4) * vAlpha;

  gl_FragColor = vec4(gold, alpha);
}
