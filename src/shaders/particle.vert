uniform float uTime;
attribute float aSize;
attribute float aSpeed;
attribute float aOffset;
attribute float aRadius;

varying float vAlpha;
varying float vSize;

void main() {
  vec3 pos = position;

  // Orbit around origin at varying radii and speeds
  float angle = uTime * aSpeed + aOffset;
  float rx = cos(angle) * aRadius;
  float ry = sin(angle * 0.7 + aOffset) * aRadius * 0.6;

  pos.x += rx;
  pos.y += ry + sin(uTime * 0.4 + aOffset) * 0.2;
  pos.z += cos(angle * 1.3) * 0.3;

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  gl_PointSize = aSize * (280.0 / -mvPos.z);
  gl_Position = projectionMatrix * mvPos;

  vAlpha = 0.35 + 0.65 * abs(sin(uTime * 0.8 + aOffset));
  vSize = aSize;
}
