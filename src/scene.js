import * as THREE from 'three'
import { gsap } from 'gsap'
import portraitVert  from './shaders/portrait.vert?raw'
import portraitFrag  from './shaders/portrait.frag?raw'
import haloVert      from './shaders/halo.vert?raw'
import haloFrag      from './shaders/halo.frag?raw'
import particleVert  from './shaders/particle.vert?raw'
import particleFrag  from './shaders/particle.frag?raw'

const PORTRAIT_URLS = [
  `${import.meta.env.BASE_URL}textures/portrait1.jpg`,
  `${import.meta.env.BASE_URL}textures/portrait2.jpg`,
  `${import.meta.env.BASE_URL}textures/portrait3.jpg`,
  `${import.meta.env.BASE_URL}textures/portrait4.jpg`,
  `${import.meta.env.BASE_URL}textures/portrait5.jpg`,
]

// ── Procedural displacement/noise texture ────────────────────────────────────
function makeDispTex(size = 512) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(size, size)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const nx = x / size, ny = y / size

      // Multi-octave smooth noise → organic displacement field
      let rx = 0, ry = 0
      rx += Math.sin(nx * 6.28 * 1.0 + 1.2) * Math.cos(ny * 6.28 * 1.0 + 0.5) * 0.500
      rx += Math.sin(nx * 6.28 * 2.3 + 2.3) * Math.cos(ny * 6.28 * 2.1 + 1.1) * 0.250
      rx += Math.sin(nx * 6.28 * 5.1 + 0.7) * Math.cos(ny * 6.28 * 4.7 + 3.1) * 0.125
      rx += Math.sin(nx * 6.28 * 9.3 + 3.9) * Math.cos(ny * 6.28 * 8.2 + 0.4) * 0.062

      ry += Math.cos(nx * 6.28 * 1.0 + 0.8) * Math.sin(ny * 6.28 * 1.0 + 2.4) * 0.500
      ry += Math.cos(nx * 6.28 * 2.7 + 1.9) * Math.sin(ny * 6.28 * 2.3 + 0.3) * 0.250
      ry += Math.cos(nx * 6.28 * 4.1 + 3.5) * Math.sin(ny * 6.28 * 5.3 + 1.7) * 0.125
      ry += Math.cos(nx * 6.28 * 7.9 + 2.1) * Math.sin(ny * 6.28 * 9.1 + 3.2) * 0.062

      img.data[i]     = Math.floor(((rx / 0.937) + 1) * 0.5 * 255)
      img.data[i + 1] = Math.floor(((ry / 0.937) + 1) * 0.5 * 255)
      img.data[i + 2] = 128
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  return tex
}

// ── Main scene ───────────────────────────────────────────────────────────────
export function createScene(canvas) {

  // Renderer
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(canvas.clientWidth, canvas.clientHeight)
  renderer.setClearColor(0x000000, 0)

  // Scene / Camera
  const scene  = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(55, canvas.clientWidth / canvas.clientHeight, 0.1, 100)
  camera.position.z = 5

  // Shared displacement texture
  const dispTex = makeDispTex(512)

  // Texture loader
  const loader = new THREE.TextureLoader()

  // ── Halo ──────────────────────────────────────────────────────────────────
  function makeHalo() {
    const mat = new THREE.ShaderMaterial({
      vertexShader:   haloVert,
      fragmentShader: haloFrag,
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 } },
      transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    })
    const m = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 5.5), mat)
    m.position.z = -0.12
    scene.add(m)
    return m
  }

  // ── Portrait ──────────────────────────────────────────────────────────────
  function makePortrait(url) {
    const placeholder = new THREE.DataTexture(new Uint8Array([50, 35, 15, 255]), 1, 1, THREE.RGBAFormat)

    const mat = new THREE.ShaderMaterial({
      vertexShader:   portraitVert,
      fragmentShader: portraitFrag,
      uniforms: {
        uTexture:     { value: placeholder },
        uDisplacement:{ value: dispTex },
        uStrength:    { value: 0 },
        uTime:        { value: 0 },
        uAlpha:       { value: 0 },
        uMouse:       { value: new THREE.Vector2(0.5, 0.5) },
        uMouseStr:    { value: 0 },
      },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    })

    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 3.75, 48, 48), mat)
    scene.add(m)

    loader.load(url, tex => {
      tex.colorSpace = THREE.SRGBColorSpace
      mat.uniforms.uTexture.value = tex
    })

    return m
  }

  // Build portraits (no halo)
  const N = PORTRAIT_URLS.length
  const halos    = Array.from({ length: N }, () => ({ material: { uniforms: { uAlpha: { value: 0 }, uTime: { value: 0 } } } })) // dummy
  const portraits = PORTRAIT_URLS.map(url => makePortrait(url))

  // ── Particles (gold sparkles orbiting the portrait) ───────────────────────
  // Particles orbit OUTSIDE the portrait (min radius 2.1 = just beyond the painting edge)
  const PC = 80
  const pPos  = new Float32Array(PC * 3)
  const pSize = new Float32Array(PC)
  const pSpd  = new Float32Array(PC)
  const pOff  = new Float32Array(PC)
  const pRad  = new Float32Array(PC)

  for (let i = 0; i < PC; i++) {
    pPos[i*3] = pPos[i*3+1] = pPos[i*3+2] = 0
    pSize[i] = Math.random() * 2.2 + 0.6
    pSpd[i]  = (Math.random() * 0.18 + 0.04) * (Math.random() > 0.5 ? 1 : -1)
    pOff[i]  = Math.random() * Math.PI * 2
    pRad[i]  = Math.random() * 1.4 + 2.1  // 2.1 → 3.5, safely outside the painting
  }

  const pGeo = new THREE.BufferGeometry()
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3))
  pGeo.setAttribute('aSize',    new THREE.BufferAttribute(pSize, 1))
  pGeo.setAttribute('aSpeed',   new THREE.BufferAttribute(pSpd, 1))
  pGeo.setAttribute('aOffset',  new THREE.BufferAttribute(pOff, 1))
  pGeo.setAttribute('aRadius',  new THREE.BufferAttribute(pRad, 1))

  const pMat = new THREE.ShaderMaterial({
    vertexShader: particleVert, fragmentShader: particleFrag,
    uniforms: { uTime: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })
  scene.add(new THREE.Points(pGeo, pMat))

  // ── State ──────────────────────────────────────────────────────────────────
  let activeIdx   = 0
  let camMX = 0, camMY = 0, targetCamMX = 0, targetCamMY = 0

  // Scroll velocity → distortion strength
  let lastScrollY     = window.scrollY
  let scrollVelocity  = 0
  let dispStrength    = 0   // current distortion level (0-1)

  window.addEventListener('scroll', () => {
    const delta    = Math.abs(window.scrollY - lastScrollY)
    scrollVelocity = Math.min(delta / 30, 1.0)
    lastScrollY    = window.scrollY
  }, { passive: true })

  // Mouse position & ripple strength
  let mouseUV  = new THREE.Vector2(0.5, 0.5)
  let mouseStr = 0
  let mouseDecay = 0

  window.addEventListener('mousemove', e => {
    targetCamMX = (e.clientX / window.innerWidth  - 0.5) * 2
    targetCamMY = (e.clientY / window.innerHeight - 0.5) * 2

    // Convert to UV of the portrait plane
    mouseUV.set(e.clientX / window.innerWidth, 1 - e.clientY / window.innerHeight)
    mouseStr   = 1.0
    mouseDecay = 0
  }, { passive: true })

  // ── Show first portrait ────────────────────────────────────────────────────
  gsap.to(halos[0].material.uniforms.uAlpha,     { value: 1, duration: 2.0, ease: 'power2.out' })
  gsap.to(portraits[0].material.uniforms.uAlpha, { value: 1, duration: 2.0, ease: 'power2.out' })

  // ── Portrait switch ────────────────────────────────────────────────────────
  function switchTo(idx) {
    if (idx === activeIdx || idx >= N) return
    const prev = activeIdx
    activeIdx  = idx

    // Crank up distortion during transition (like the Shopify morphing effect)
    gsap.to(portraits[prev].material.uniforms.uStrength, { value: 1, duration: 0.4 })
    gsap.to(portraits[idx].material.uniforms.uStrength,  { value: 1, duration: 0.4 })

    gsap.to(halos[prev].material.uniforms.uAlpha,     { value: 0, duration: 0.9, ease: 'power2.in' })
    gsap.to(portraits[prev].material.uniforms.uAlpha, {
      value: 0, duration: 0.9, ease: 'power2.in',
      onComplete: () => { portraits[prev].material.uniforms.uStrength.value = 0 },
    })

    gsap.to(halos[idx].material.uniforms.uAlpha,     { value: 1, duration: 1.0, delay: 0.4, ease: 'power2.out' })
    gsap.to(portraits[idx].material.uniforms.uAlpha, {
      value: 1, duration: 1.0, delay: 0.4, ease: 'power2.out',
      onComplete: () => {
        gsap.to(portraits[idx].material.uniforms.uStrength, { value: 0, duration: 0.8 })
      },
    })
  }

  // ── Resize ────────────────────────────────────────────────────────────────
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)

  // ── Render loop ────────────────────────────────────────────────────────────
  const clock = new THREE.Clock()

  ;(function tick() {
    requestAnimationFrame(tick)
    const t = clock.getElapsedTime()
    const dt = clock.getDelta ? 0.016 : 0.016

    // Smooth scroll distortion (builds up on fast scroll, decays to 0)
    dispStrength  += (scrollVelocity - dispStrength) * 0.12
    scrollVelocity *= 0.88

    // Mouse ripple decay
    mouseDecay += 0.016
    const mStrCurrent = Math.max(0, mouseStr - mouseDecay * 1.8)

    // Update active portrait uniforms
    const ap = portraits[activeIdx]
    ap.material.uniforms.uStrength.value = dispStrength
    ap.material.uniforms.uMouse.value.copy(mouseUV)
    ap.material.uniforms.uMouseStr.value  = mStrCurrent

    // Update time on all
    halos.forEach(h    => { h.material.uniforms.uTime.value = t })
    portraits.forEach(p => { p.material.uniforms.uTime.value = t })
    pMat.uniforms.uTime.value = t

    // Smooth camera parallax
    camMX += (targetCamMX - camMX) * 0.05
    camMY += (targetCamMY - camMY) * 0.05
    camera.position.x += (camMX * 0.22 - camera.position.x) * 0.04
    camera.position.y += (-camMY * 0.16 - camera.position.y) * 0.04
    camera.lookAt(0, 0, 0)

    renderer.render(scene, camera)
  }())

  return { switchTo, resize }
}
