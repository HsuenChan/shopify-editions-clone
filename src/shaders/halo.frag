uniform float uTime;
uniform float uAlpha;

varying vec2 vUv;

void main() {
  vec2 c = vUv - 0.5;
  float dist = length(c);

  // Soft outer glow — fog of golden light
  float outerGlow = pow(max(0.0, 1.0 - dist * 2.2), 2.8) * 0.55;

  // The sacred ring itself
  float r0 = 0.34;
  float r1 = 0.42;
  float ring = smoothstep(r0, r0 + 0.018, dist)
             * smoothstep(r1, r1 - 0.018, dist);

  // Second fainter ring
  float r2 = 0.46;
  float r3 = 0.50;
  float ring2 = smoothstep(r2, r2 + 0.012, dist)
              * smoothstep(r3, r3 - 0.012, dist) * 0.35;

  // Pulsing — slow breath
  float pulse      = 0.88 + 0.12 * sin(uTime * 1.05);
  float slowPulse  = 0.96 + 0.04 * sin(uTime * 0.38 + 1.2);

  // Gold colours
  vec3 goldCore  = vec3(1.00, 0.94, 0.58);
  vec3 goldOuter = vec3(0.82, 0.62, 0.22);

  float brightness = ring + ring2 * 0.5;
  vec3 gold = mix(goldOuter, goldCore, brightness);

  float alpha = (ring + ring2 + outerGlow) * pulse * slowPulse * uAlpha;

  gl_FragColor = vec4(gold, clamp(alpha, 0.0, 1.0));
}
