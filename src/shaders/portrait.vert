uniform sampler2D uDisplacement;
uniform float uStrength;
uniform float uTime;
varying vec2 vUv;

void main() {
  vUv = uv;

  // Scroll-driven wave displacement on the mesh itself
  vec4 disp = texture2D(uDisplacement, uv + vec2(uTime * 0.018, uTime * 0.012));
  vec3 pos = position;
  pos.z += (disp.r - 0.5) * uStrength * 0.6;
  pos.x += (disp.g - 0.5) * uStrength * 0.35;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
