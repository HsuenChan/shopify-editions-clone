import Lenis from 'lenis';
import * as THREE from 'three';

// ── Lenis 平滑捲動 ───────────────────────────────────────────────────────────
const lenis = new Lenis();

// ── Shader：上層（person）彩色 → 灰階 → 從中心向外溶解 + 閃爍邊緣 ─────────
const dissolveVertShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const dissolveFragShader = `
  uniform sampler2D uTexture;
  uniform vec2  uResolution;
  uniform vec2  uImageResolution;
  uniform float uDissolve;
  uniform vec2  uCenter;
  uniform float uTime;
  uniform float uGrayscale;
  uniform float uEdgeIntensity;
  uniform float uEdgeBrightness;
  varying vec2 vUv;

  mat3 sobelX = mat3(-1.0,0.0,1.0, -2.0,0.0,2.0, -1.0,0.0,1.0);
  mat3 sobelY = mat3(-1.0,-2.0,-1.0, 0.0,0.0,0.0, 1.0,2.0,1.0);

  float getLuminance(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }

  float sobelEdge(sampler2D tex, vec2 uv, vec2 texelSize){
    float gx = 0.0, gy = 0.0;
    for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){
      vec2 off = vec2(float(i),float(j)) * texelSize;
      float lum = getLuminance(texture2D(tex, uv+off).rgb);
      gx += lum * sobelX[i+1][j+1];
      gy += lum * sobelY[i+1][j+1];
    }
    return sqrt(gx*gx + gy*gy);
  }

  float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }

  float noise(vec2 p){
    vec2 i=floor(p), f=fract(p);
    f = f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
  }

  float fbm(vec2 p){
    float v=0.0, a=0.5, freq=1.0;
    for(int i=0;i<5;i++){ v+=a*noise(p*freq); a*=0.5; freq*=2.0; }
    return v;
  }

  void main(){
    float screenAspect = uResolution.x / uResolution.y;
    float imgAspect    = uImageResolution.x / uImageResolution.y;

    float hFrac, wFrac;
    if (imgAspect > screenAspect) {
      wFrac = 1.0; hFrac = wFrac * screenAspect / imgAspect;
    } else {
      hFrac = 1.0; wFrac = hFrac * imgAspect / screenAspect;
    }

    float xCenter = 0.42;
    float yCenter = 0.50;
    float x0 = xCenter - wFrac * 0.5;
    float x1 = xCenter + wFrac * 0.5;
    float y0 = yCenter - hFrac * 0.5;
    float y1 = yCenter + hFrac * 0.5;

    if (vUv.x < x0 || vUv.x > x1 || vUv.y < y0 || vUv.y > y1) {
      gl_FragColor = vec4(0.0);
      return;
    }

    vec2 uv = vec2(
      (vUv.x - x0) / wFrac,
      (vUv.y - y0) / hFrac
    );

    // 邊緣柔化（消除硬邊 border）
    float fadeX = smoothstep(x0, x0+0.04, vUv.x) * smoothstep(x1, x1-0.04, vUv.x);
    float fadeY = smoothstep(y0, y0+0.02, vUv.y) * smoothstep(y1, y1-0.02, vUv.y);
    float edgeFade = fadeX * fadeY;

    vec4 texColor = texture2D(uTexture, uv);

    // 灰階漸變
    float gray = getLuminance(texColor.rgb);
    texColor.rgb = mix(texColor.rgb, vec3(gray), uGrayscale);

    // 從中心向外的 radial 距離（修正長寬比）
    vec2 centeredUv = vUv - uCenter;
    float aspect = uResolution.x / uResolution.y;
    centeredUv.x *= aspect;
    float dist = length(centeredUv);

    // 噪波邊緣（讓溶解邊緣有鋸齒感 + 閃爍）
    float angle = atan(centeredUv.y, centeredUv.x);
    float noiseScale = 6.0;
    vec2 pixUv = floor(vUv * uResolution / noiseScale) * noiseScale / uResolution;
    float blockNoise   = fbm(pixUv * 100.0) * 0.15;
    float angularNoise = fbm(vec2(angle * 5.0, 0.0)) * 0.15;
    float noisyDist    = dist + blockNoise + angularNoise;

    float maxDist = length(vec2(aspect*0.5, 0.5));
    float normDist = noisyDist / maxDist;

    float dissolveThreshold = uDissolve * 1.5;

    // Sobel 邊緣偵測
    vec2 texelSize = 1.0 / uResolution;
    float edge = sobelEdge(uTexture, uv, texelSize);
    edge = pow(edge, 0.7) * 2.0;
    edge = clamp(edge, 0.0, 1.0);

    // 溶解遮罩（從中心往外顯現消失）
    float dissolveMask = smoothstep(dissolveThreshold-0.03, dissolveThreshold, normDist);

    // 邊緣發光
    vec3 edgeColor = vec3(1.0, 1.0, 1.0);
    vec3 baseColor = mix(texColor.rgb, vec3(0.0), uGrayscale);
    float edgeGlow = edge * uEdgeIntensity * 2.0 * (1.0 + uGrayscale * 3.0);
    vec3 finalColor = baseColor + edgeColor * edgeGlow * uEdgeBrightness;

    // 溶解邊緣的閃爍粒子
    float edgeZoneWidth = 0.15*(1.0-uDissolve) + 0.02;
    float edgeZone = smoothstep(dissolveThreshold-edgeZoneWidth, dissolveThreshold-edgeZoneWidth+0.04, normDist)
                   * smoothstep(dissolveThreshold+0.02, dissolveThreshold-0.02, normDist);
    float sparkle = hash(floor(vUv * uResolution / 4.0)) * edgeZone;
    float edgeBrightness = (1.0-uDissolve) * uEdgeBrightness * (1.0+uGrayscale*2.0);
    finalColor += vec3(sparkle * 3.0 * edgeBrightness);

    gl_FragColor = vec4(finalColor, dissolveMask * texColor.a * edgeFade);
  }
`;

// ── Shader：下層（bg）蝕刻/版畫 → 彩色顯現 ──────────────────────────────────
const revealFragShader = `
  uniform sampler2D uTexture;
  uniform vec2  uResolution;
  uniform vec2  uImageResolution;
  uniform float uEdgeIntensity;
  uniform float uDarkness;
  uniform float uGrayscale;
  uniform float uUvSliceY;
  varying vec2 vUv;

  mat3 sobelX = mat3(-1.0,0.0,1.0,-2.0,0.0,2.0,-1.0,0.0,1.0);
  mat3 sobelY = mat3(-1.0,-2.0,-1.0,0.0,0.0,0.0,1.0,2.0,1.0);
  float getLuminance(vec3 c){ return dot(c,vec3(0.299,0.587,0.114)); }
  float sobelEdge(sampler2D tex,vec2 uv,vec2 ts){
    float gx=0.0,gy=0.0;
    for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){
      vec2 off=vec2(float(i),float(j))*ts;
      float lum=getLuminance(texture2D(tex,uv+off).rgb);
      gx+=lum*sobelX[i+1][j+1]; gy+=lum*sobelY[i+1][j+1];
    }
    return sqrt(gx*gx+gy*gy);
  }

  void main(){
    vec2 ratio = vec2(
      min((uResolution.x/uResolution.y)/(uImageResolution.x/uImageResolution.y),1.0),
      min((uResolution.y/uResolution.x)/(uImageResolution.y/uImageResolution.x),1.0)
    );
    vec2 uv = vec2(
      vUv.x*ratio.x+(1.0-ratio.x)*0.5,
      vUv.y*ratio.y+(1.0-ratio.y)*0.5
    );
    uv.y = uv.y * 0.5 + uUvSliceY;

    vec4 texColor = texture2D(uTexture, uv);
    float gray = getLuminance(texColor.rgb);
    texColor.rgb = mix(texColor.rgb, vec3(gray), uGrayscale);

    vec2 texelSize = 1.0 / uResolution;
    float edge = sobelEdge(uTexture, uv, texelSize);
    edge = pow(edge, 0.7) * 2.0;
    edge = clamp(edge, 0.0, 1.0);

    vec3 baseColor = mix(texColor.rgb, vec3(0.0), uDarkness);
    vec3 finalColor = clamp(baseColor + vec3(1.0)*edge*uEdgeIntensity*2.0, 0.0, 1.0);
    gl_FragColor = vec4(finalColor, texColor.a);
  }
`;

// ── Shader：portrait2 人物層（portrait-bounds UV + 下半 sprite + 蝕刻顯現） ──
const revealPersonFragShader = `
  uniform sampler2D uTexture;
  uniform vec2  uResolution;
  uniform vec2  uImageResolution;
  uniform float uEdgeIntensity;
  uniform float uDarkness;
  uniform float uGrayscale;
  uniform float uUvSliceY;
  varying vec2 vUv;

  mat3 sobelX = mat3(-1.0,0.0,1.0,-2.0,0.0,2.0,-1.0,0.0,1.0);
  mat3 sobelY = mat3(-1.0,-2.0,-1.0,0.0,0.0,0.0,1.0,2.0,1.0);
  float getLuminance(vec3 c){ return dot(c,vec3(0.299,0.587,0.114)); }
  float sobelEdge(sampler2D tex,vec2 uv,vec2 ts){
    float gx=0.0,gy=0.0;
    for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){
      vec2 off=vec2(float(i),float(j))*ts;
      float lum=getLuminance(texture2D(tex,uv+off).rgb);
      gx+=lum*sobelX[i+1][j+1]; gy+=lum*sobelY[i+1][j+1];
    }
    return sqrt(gx*gx+gy*gy);
  }

  void main(){
    float screenAspect = uResolution.x / uResolution.y;
    float imgAspect    = uImageResolution.x / uImageResolution.y;

    float hFrac, wFrac;
    if (imgAspect > screenAspect) {
      wFrac = 1.0; hFrac = wFrac * screenAspect / imgAspect;
    } else {
      hFrac = 1.0; wFrac = hFrac * imgAspect / screenAspect;
    }

    float xCenter = 0.5;
    float yCenter = 0.42;
    float x0 = xCenter - wFrac*0.5; float x1 = xCenter + wFrac*0.5;
    float y0 = yCenter - hFrac*0.5; float y1 = yCenter + hFrac*0.5;

    if (vUv.x < x0 || vUv.x > x1 || vUv.y < y0 || vUv.y > y1) {
      gl_FragColor = vec4(0.0); return;
    }

    vec2 uv = vec2((vUv.x-x0)/wFrac, (vUv.y-y0)/hFrac);

    float fadeX = smoothstep(x0,x0+0.04,vUv.x)*smoothstep(x1,x1-0.04,vUv.x);
    float fadeY = smoothstep(y0,y0+0.02,vUv.y)*smoothstep(y1,y1-0.02,vUv.y);

    uv.y = uv.y * 0.5 + uUvSliceY;

    vec4 texColor = texture2D(uTexture, uv);
    float gray = getLuminance(texColor.rgb);
    texColor.rgb = mix(texColor.rgb, vec3(gray), uGrayscale);

    vec2 texelSize = 1.0 / uResolution;
    float edge = sobelEdge(uTexture, uv, texelSize);
    edge = pow(edge, 0.7) * 2.0;
    edge = clamp(edge, 0.0, 1.0);

    vec3 baseColor = mix(texColor.rgb, vec3(0.0), uDarkness);
    vec3 finalColor = clamp(baseColor + vec3(1.0)*edge*uEdgeIntensity*2.0, 0.0, 1.0);
    float bottomFade = smoothstep(0.0, 0.15, uv.y);
    gl_FragColor = vec4(finalColor, texColor.a * fadeX * fadeY * bottomFade);
  }
`;

// ── Shader：bg 溶解（全屏 cover UV + 溶解 + 閃爍邊緣） ───────────────────────
const dissolveBgFragShader = `
  uniform sampler2D uTexture;
  uniform vec2  uResolution;
  uniform vec2  uImageResolution;
  uniform float uDissolve;
  uniform vec2  uCenter;
  uniform float uGrayscale;
  uniform float uEdgeIntensity;
  uniform float uEdgeBrightness;
  varying vec2 vUv;

  mat3 sobelX = mat3(-1.0,0.0,1.0,-2.0,0.0,2.0,-1.0,0.0,1.0);
  mat3 sobelY = mat3(-1.0,-2.0,-1.0,0.0,0.0,0.0,1.0,2.0,1.0);
  float getLuminance(vec3 c){ return dot(c,vec3(0.299,0.587,0.114)); }
  float sobelEdge(sampler2D tex,vec2 uv,vec2 ts){
    float gx=0.0,gy=0.0;
    for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){
      vec2 off=vec2(float(i),float(j))*ts;
      float lum=getLuminance(texture2D(tex,uv+off).rgb);
      gx+=lum*sobelX[i+1][j+1]; gy+=lum*sobelY[i+1][j+1];
    }
    return sqrt(gx*gx+gy*gy);
  }
  float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float noise(vec2 p){
    vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
  }
  float fbm(vec2 p){
    float v=0.0,a=0.5,freq=1.0;
    for(int i=0;i<5;i++){v+=a*noise(p*freq);a*=0.5;freq*=2.0;}
    return v;
  }

  void main(){
    vec2 ratio=vec2(
      min((uResolution.x/uResolution.y)/(uImageResolution.x/uImageResolution.y),1.0),
      min((uResolution.y/uResolution.x)/(uImageResolution.y/uImageResolution.x),1.0)
    );
    vec2 uv=vec2(vUv.x*ratio.x+(1.0-ratio.x)*0.5, vUv.y*ratio.y+(1.0-ratio.y)*0.5);

    vec4 texColor=texture2D(uTexture,uv);
    float gray=getLuminance(texColor.rgb);
    texColor.rgb=mix(texColor.rgb,vec3(gray),uGrayscale);

    vec2 centeredUv=vUv-uCenter;
    float aspect=uResolution.x/uResolution.y;
    centeredUv.x*=aspect;
    float dist=length(centeredUv);
    float angle=atan(centeredUv.y,centeredUv.x);
    vec2 pixUv=floor(vUv*uResolution/6.0)*6.0/uResolution;
    float noisyDist=dist+fbm(pixUv*100.0)*0.15+fbm(vec2(angle*5.0,0.0))*0.15;
    float maxDist=length(vec2(aspect*0.5,0.5));
    float normDist=noisyDist/maxDist;
    float dissolveThreshold=uDissolve*1.5;

    float edge=sobelEdge(uTexture,uv,1.0/uResolution);
    edge=clamp(pow(edge,0.7)*2.0,0.0,1.0);
    float dissolveMask=smoothstep(dissolveThreshold-0.03,dissolveThreshold,normDist);

    vec3 baseColor=mix(texColor.rgb,vec3(0.0),uGrayscale);
    vec3 finalColor=baseColor+vec3(1.0)*edge*uEdgeIntensity*2.0*(1.0+uGrayscale*3.0)*uEdgeBrightness;
    float edgeZoneWidth=0.15*(1.0-uDissolve)+0.02;
    float edgeZone=smoothstep(dissolveThreshold-edgeZoneWidth,dissolveThreshold-edgeZoneWidth+0.04,normDist)
                  *smoothstep(dissolveThreshold+0.02,dissolveThreshold-0.02,normDist);
    finalColor+=vec3(hash(floor(vUv*uResolution/4.0))*edgeZone*3.0*(1.0-uDissolve)*uEdgeBrightness*(1.0+uGrayscale*2.0));

    gl_FragColor=vec4(finalColor,dissolveMask*texColor.a);
  }
`;

// ── Shader：眼球層（直接顯示 alpha，視差由 mesh 位移產生） ───────────────────
const eyesFragShader = `
  uniform sampler2D uTexture;
  uniform vec2  uResolution;
  uniform vec2  uImageResolution;
  uniform float uOpacity;
  uniform float uBrightness;
  uniform float uEyeScale;
  uniform float uEyeAnchorX;
  uniform float uEyeAnchorY;
  uniform vec2  uMouseOffset;
  varying vec2 vUv;

  void main(){
    float screenAspect = uResolution.x / uResolution.y;
    float imgAspect    = uImageResolution.x / uImageResolution.y;

    float hFrac, wFrac;
    if (imgAspect > screenAspect) {
      wFrac = 1.0; hFrac = wFrac * screenAspect / imgAspect;
    } else {
      hFrac = 1.0; wFrac = hFrac * imgAspect / screenAspect;
    }

    float xCenter = 0.42;
    float x0 = xCenter - wFrac * 0.5;
    float x1 = xCenter + wFrac * 0.5;
    float y0 = 0.5 - hFrac * 0.5;
    float y1 = 0.5 + hFrac * 0.5;

    if (vUv.x < x0 || vUv.x > x1 || vUv.y < y0 || vUv.y > y1) {
      gl_FragColor = vec4(0.0);
      return;
    }

    // portrait-bounds UV [0,1]
    vec2 uv = vec2(
      (vUv.x - x0) / wFrac,
      (vUv.y - y0) / hFrac
    );

    // zoom-out：以 eyeAnchor 為中心縮小顯示
    vec2 eyeAnchor = vec2(uEyeAnchorX, uEyeAnchorY);
    vec2 eyeUv = (uv - eyeAnchor) * uEyeScale + eyeAnchor;

    // 順時鐘 5° 旋轉（UV 逆時鐘 = 圖片順時鐘）
    float rotA = 0.005;
    vec2 rc = eyeUv - eyeAnchor;
    eyeUv = vec2(cos(rotA)*rc.x - sin(rotA)*rc.y, sin(rotA)*rc.x + cos(rotA)*rc.y) + eyeAnchor;

    // 滑鼠追蹤：偏移眼球 UV 讓眼珠注視滑鼠方向
    // 負 x：mouse 往右 → UV 往左 → 眼珠看起來往右
    vec2 trackedUv = clamp(eyeUv - uMouseOffset, 0.0, 1.0);

    vec4 color = texture2D(uTexture, trackedUv);
    gl_FragColor = vec4(color.rgb * uBrightness, color.a * uOpacity);
  }
`;

// ── Scene 1（上層：person 溶解） ──────────────────────────────────────────────
const container1 = document.querySelector('.canvas1');
const scene1 = new THREE.Scene();
const camera1 = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
camera1.position.z = 1;
const renderer1 = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer1.setSize(window.innerWidth, window.innerHeight);
renderer1.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container1.appendChild(renderer1.domElement);

// ── Scene 2（下層：bg 蝕刻顯現） ──────────────────────────────────────────────
const container2 = document.querySelector('.canvas2');
const scene2 = new THREE.Scene();
const camera2 = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
camera2.position.z = 1;
const renderer2 = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer2.setSize(window.innerWidth, window.innerHeight);
renderer2.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container2.appendChild(renderer2.domElement);

// ── Scene 4（最底層：portrait2 蝕刻顯現） ────────────────────────────────────
const container4 = document.querySelector('.canvas4');
const scene4 = new THREE.Scene();
const camera4 = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
camera4.position.z = 1;
const renderer4 = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer4.setSize(window.innerWidth, window.innerHeight);
renderer4.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container4.appendChild(renderer4.domElement);

// ── Scene 5（portrait2 人物層） ───────────────────────────────────────────────
const container5 = document.querySelector('.canvas5');
const scene5 = new THREE.Scene();
const camera5 = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
camera5.position.z = 1;
const renderer5 = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer5.setSize(window.innerWidth, window.innerHeight);
renderer5.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container5.appendChild(renderer5.domElement);

// ── Scene 3（最上層：眼球視差） ───────────────────────────────────────────────
const container3 = document.querySelector('.canvas3');
const scene3 = new THREE.Scene();
const camera3 = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
camera3.position.z = 1;
const renderer3 = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer3.setSize(window.innerWidth, window.innerHeight);
renderer3.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container3.appendChild(renderer3.domElement);

const geometry = new THREE.PlaneGeometry(2, 2);
const loader = new THREE.TextureLoader();

let material1, material2, material3, material4, material5, mesh1, mesh2, mesh3, mesh4, mesh5;

// 上層：person.png（溶解消失）
loader.load(`${import.meta.env.BASE_URL}textures/person.png`, (texture) => {
  material1 = new THREE.ShaderMaterial({
    uniforms: {
      uTexture: { value: texture },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      uImageResolution: { value: new THREE.Vector2(texture.image.width, texture.image.height) },
      uDissolve: { value: 0.0 },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uTime: { value: 0.0 },
      uGrayscale: { value: 0.0 },
      uEdgeIntensity: { value: 0.0 },
      uEdgeBrightness: { value: 1.0 },
    },
    vertexShader: dissolveVertShader,
    fragmentShader: dissolveFragShader,
    transparent: true,
  });
  mesh1 = new THREE.Mesh(geometry, material1);
  scene1.add(mesh1);
});

// 下層：bg.png（溶解消失）
loader.load(`${import.meta.env.BASE_URL}textures/bg.png`, (texture) => {
  material2 = new THREE.ShaderMaterial({
    uniforms: {
      uTexture: { value: texture },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      uImageResolution: { value: new THREE.Vector2(texture.image.width, texture.image.height) },
      uDissolve: { value: 0.0 },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uGrayscale: { value: 0.0 },
      uEdgeIntensity: { value: 0.0 },
      uEdgeBrightness: { value: 1.0 },
    },
    vertexShader: dissolveVertShader,
    fragmentShader: dissolveBgFragShader,
    transparent: true,
  });
  mesh2 = new THREE.Mesh(geometry, material2);
  mesh2.scale.set(1.1, 1.1, 1);
  scene2.add(mesh2);
});

// 最底層：ChatGPT Image 3.png 上半 = bg（蝕刻 → 全彩顯現）
loader.load(`${import.meta.env.BASE_URL}textures/ChatGPT Image 3.png`, (texture) => {
  const halfH = texture.image.height / 2;

  material4 = new THREE.ShaderMaterial({
    uniforms: {
      uTexture: { value: texture },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      uImageResolution: { value: new THREE.Vector2(texture.image.width, halfH) },
      uEdgeIntensity: { value: 0.6 },
      uDarkness: { value: 1.0 },
      uGrayscale: { value: 1.0 },
      uUvSliceY: { value: 0.5 },
    },
    vertexShader: dissolveVertShader,
    fragmentShader: revealFragShader,
    transparent: true,
  });
  mesh4 = new THREE.Mesh(geometry, material4);
  scene4.add(mesh4);

  material5 = new THREE.ShaderMaterial({
    uniforms: {
      uTexture: { value: texture },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      uImageResolution: { value: new THREE.Vector2(texture.image.width, halfH) },
      uEdgeIntensity: { value: 0.6 },
      uDarkness: { value: 1.0 },
      uGrayscale: { value: 1.0 },
      uUvSliceY: { value: 0.0 },
    },
    vertexShader: dissolveVertShader,
    fragmentShader: revealPersonFragShader,
    transparent: true,
  });
  mesh5 = new THREE.Mesh(geometry, material5);
  scene5.add(mesh5);
});

// 最上層：eyes.png（視差最大，追視效果）
loader.load(`${import.meta.env.BASE_URL}textures/eyes.png`, (texture) => {
  material3 = new THREE.ShaderMaterial({
    uniforms: {
      uTexture: { value: texture },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      uImageResolution: { value: new THREE.Vector2(texture.image.width, texture.image.height) },
      uOpacity: { value: 1.0 },
      uBrightness: { value: 0.7 },
      uEyeScale: { value: 3.4 },
      uEyeAnchorX: { value: 0.54 },
      uEyeAnchorY: { value: 0.78 },
      uMouseOffset: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: dissolveVertShader,
    fragmentShader: eyesFragShader,
    transparent: true,
  });
  mesh3 = new THREE.Mesh(geometry, material3);
  scene3.add(mesh3);
});

// ── UI 元素 ───────────────────────────────────────────────────────────────────
const caption1 = document.querySelector('.ui__caption--1');
const caption2 = document.querySelector('.ui__caption--2');
const sectionTop = document.querySelector('.ui__section--top');
const sectionBottom = document.querySelector('.ui__section--bottom');
const uiLayer = document.querySelector('.ui');

// ── 滑鼠視差 ─────────────────────────────────────────────────────────────────
const mouse = { x: 0, y: 0 };
const smoothed = { x: 0, y: 0 };

window.addEventListener('mousemove', (e) => {
  mouse.x = (e.clientX / window.innerWidth - 0.5) * 2;
  mouse.y = (e.clientY / window.innerHeight - 0.5) * 2;
});

// ── Resize ────────────────────────────────────────────────────────────────────
window.addEventListener('resize', () => {
  renderer1.setSize(window.innerWidth, window.innerHeight);
  renderer2.setSize(window.innerWidth, window.innerHeight);
  renderer3.setSize(window.innerWidth, window.innerHeight);
  renderer4.setSize(window.innerWidth, window.innerHeight);
  renderer5.setSize(window.innerWidth, window.innerHeight);
  if (material1) material1.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
  if (material2) material2.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
  if (material3) material3.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
  if (material4) material4.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
  if (material5) material5.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
});

// ── Scroll → 更新 shader uniforms ─────────────────────────────────────────────
lenis.on('scroll', ({ progress }) => {
  // 上層 person：溶解 + 灰階 + 邊緣發光
  if (material1) {
    material1.uniforms.uDissolve.value = progress;
    material1.uniforms.uGrayscale.value = Math.min(1.0, progress / 0.4);
    material1.uniforms.uEdgeIntensity.value = progress * 0.5;
    material1.uniforms.uEdgeBrightness.value = 1.0 - progress;
  }

  // 下層 bg：稍微延遲後溶解消失（progress 0.1→0.8）
  if (material2) {
    const bgP = Math.max(0, Math.min(1.0, (progress - 0.1) / 0.7));
    material2.uniforms.uDissolve.value = bgP;
    material2.uniforms.uGrayscale.value = Math.min(1.0, bgP / 0.4);
    material2.uniforms.uEdgeIntensity.value = bgP * 0.5;
    material2.uniforms.uEdgeBrightness.value = 1.0 - bgP;
  }

  // portrait2 bg + person：後半段從蝕刻顯現（progress 0.5→1.0）
  if (material4 && material5) {
    const p4 = Math.max(0, Math.min(1.0, (progress - 0.5) / 0.5));
    material4.uniforms.uEdgeIntensity.value = 0.6 * (1.0 - p4);
    material4.uniforms.uDarkness.value = 1.0 - p4;
    material4.uniforms.uGrayscale.value = 1.0 - p4;
    material5.uniforms.uEdgeIntensity.value = 0.6 * (1.0 - p4);
    material5.uniforms.uDarkness.value = 1.0 - p4;
    material5.uniforms.uGrayscale.value = 1.0 - p4;
  }

  // 眼球層：隨 person 溶解而淡出
  if (material3) {
    material3.uniforms.uOpacity.value = Math.max(0.0, 1.0 - progress * 2.5);
  }

  // UI：畫作標注切換
  const fadeOut = Math.min(1.0, progress * 3.0);
  const fadeIn = Math.max(0.0, progress * 3.0 - 1.5);
  caption1.style.opacity = String(1 - fadeOut);
  caption2.style.opacity = String(fadeIn);
  sectionTop.style.opacity = String(1 - fadeOut);
  sectionBottom.style.opacity = String(fadeIn);
});

// ── Render loop ───────────────────────────────────────────────────────────────
function raf(time) {
  lenis.raf(time);
  const t = time * 0.001;

  // lerp 平滑插值
  const ease = 0.06;
  smoothed.x += (mouse.x - smoothed.x) * ease;
  smoothed.y += (mouse.y - smoothed.y) * ease;

  // 三層視差（強度由遠→近遞增）
  if (mesh1) {
    mesh1.position.x = smoothed.x * 0.060;  // person
    mesh1.position.y = -smoothed.y * 0.060;
  }
  if (mesh2) {
    mesh2.position.x = smoothed.x * 0.030;  // bg（最遠，最少）
    mesh2.position.y = -smoothed.y * 0.030;
  }
  if (mesh3) {
    mesh3.position.x = smoothed.x * 0.060;  // 跟 person 同步
    mesh3.position.y = -smoothed.y * 0.060;
  }
  if (material3) {
    // 微調 anchor 讓眼珠注視滑鼠
    material3.uniforms.uEyeAnchorX.value = 0.55 + smoothed.x * 0.02;
    material3.uniforms.uEyeAnchorY.value = 0.78 - smoothed.y * 0.02;
  }

  // UI 文字層：輕微反向位移
  uiLayer.style.transform = `translate(${-smoothed.x * 20}px, ${smoothed.y * 20}px)`;

  if (material1) material1.uniforms.uTime.value = t;

  if (mesh4) {
    mesh4.position.x = smoothed.x * 0.030;
    mesh4.position.y = -smoothed.y * 0.030;
  }
  if (mesh5) {
    mesh5.position.x = smoothed.x * 0.060;
    mesh5.position.y = -smoothed.y * 0.060;
  }

  renderer4.render(scene4, camera4);
  renderer5.render(scene5, camera5);
  renderer1.render(scene1, camera1);
  renderer2.render(scene2, camera2);
  renderer3.render(scene3, camera3);

  requestAnimationFrame(raf);
}
requestAnimationFrame(raf);
