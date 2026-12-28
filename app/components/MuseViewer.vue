<template>
  <div
    ref="containerRef"
    class="muse-viewer"
    :class="{ 'is-dragging': isDragOver }"
    @dragover.prevent="onDragOver"
    @dragleave.prevent="onDragLeave"
    @drop.prevent="onDrop"
  >
    <div ref="mountRef" class="viewer-canvas-mount" />

    <!-- Loading Overlay -->
    <Transition name="fade">
      <div v-if="isLoading" class="viewer-overlay">
        <div class="loading-card">
          <div class="spinner" />
          <p class="loading-title">載入 3D 模型中...</p>
          <div class="progress-track">
            <div class="progress-fill" :style="{ width: `${loadProgress}%` }" />
          </div>
          <span class="progress-text">{{ Math.round(loadProgress) }}%</span>
        </div>
      </div>
    </Transition>

    <!-- Error Overlay -->
    <Transition name="fade">
      <div v-if="errorMessage && !isLoading" class="viewer-overlay">
        <div class="error-card">
          <p class="error-title">模型載入失敗</p>
          <p class="error-detail">{{ errorMessage }}</p>
          <button type="button" class="btn btn-primary" @click="reloadDefault">
            重新載入預設模型
          </button>
        </div>
      </div>
    </Transition>

    <!-- Drag & Drop Overlay -->
    <Transition name="fade">
      <div v-if="isDragOver" class="viewer-overlay drag-overlay">
        <div class="drag-card">
          <p>放開滑鼠即可載入此 .glb / .gltf 模型</p>
        </div>
      </div>
    </Transition>

    <!-- HUD: Top-left stats -->
    <div v-if="!isLoading && !errorMessage" class="hud hud-top-left">
      <span class="hud-chip">
        <span class="hud-dot" />
        {{ modelName }}
      </span>
      <span v-if="stats" class="hud-chip hud-chip-muted">
        {{ stats.meshes }} Mesh · {{ stats.joints }} Joints · {{ stats.clips }} Clips
      </span>
      <span v-if="fps > 0" class="hud-chip hud-chip-muted tabular">
        {{ fps }} FPS
      </span>
    </div>

    <!-- HUD: Top-right quick reset -->
    <div v-if="!isLoading && !errorMessage" class="hud hud-top-right">
      <button type="button" class="hud-btn" title="重設視角" @click="resetCamera">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
        </svg>
        重設視角
      </button>
    </div>

    <!-- HUD: Bottom hint -->
    <div v-if="!isLoading && !errorMessage" class="hud hud-bottom-left">
      <span class="hud-hint">左鍵拖曳旋轉 · 滾輪縮放 · 右鍵平移 · 可拖入 .glb 檔案預覽</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

export type BackgroundPreset = 'cream' | 'mist' | 'dark' | 'sky'
export type LightingPreset = 'studio' | 'daylight' | 'rim'
export type CameraPreset = 'front' | 'threeQuarter' | 'side' | 'back' | 'closeup'
export type LoopMode = 'repeat' | 'once' | 'once-idle'

export interface ClipInfo {
  name: string
  duration: number
}

export interface ModelStats {
  meshes: number
  joints: number
  clips: number
  triangles: number
}

export interface PlaybackSnapshot {
  clipName: string | null
  currentTime: number
  duration: number
  isPlaying: boolean
}

const props = withDefaults(defineProps<{
  modelUrl: string
  modelName: string
  backgroundPreset?: BackgroundPreset
  lightingPreset?: LightingPreset
  showGrid?: boolean
  showSkeleton?: boolean
  wireframe?: boolean
  autoRotate?: boolean
  speed?: number
  crossfade?: number
  loopMode?: LoopMode
}>(), {
  backgroundPreset: 'cream',
  lightingPreset: 'studio',
  showGrid: true,
  showSkeleton: false,
  wireframe: false,
  autoRotate: false,
  speed: 1,
  crossfade: 0.28,
  loopMode: 'repeat'
})

const emit = defineEmits<{
  'clips-loaded': [clips: ClipInfo[]]
  'stats-loaded': [stats: ModelStats]
  'playback-update': [snapshot: PlaybackSnapshot]
  'clip-changed': [clipName: string | null]
  'file-dropped': [file: File]
  'error': [message: string]
  'ready': []
}>()

const containerRef = ref<HTMLElement | null>(null)
const mountRef = ref<HTMLElement | null>(null)

const isLoading = ref(true)
const loadProgress = ref(0)
const errorMessage = ref<string | null>(null)
const isDragOver = ref(false)
const stats = ref<ModelStats | null>(null)
const fps = ref(0)

// Non-reactive Three.js handles to avoid Vue Proxy overhead on WebGL objects
let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let pmremGenerator: THREE.PMREMGenerator | null = null
let envRenderTarget: THREE.WebGLRenderTarget | null = null

let hemiLight: THREE.HemisphereLight | null = null
let keyLight: THREE.DirectionalLight | null = null
let fillLight: THREE.DirectionalLight | null = null
let rimLight: THREE.DirectionalLight | null = null

let floorDisc: THREE.Mesh | null = null
let floorShadow: THREE.Mesh | null = null
let gridHelper: THREE.GridHelper | null = null

let modelRoot: THREE.Group | null = null
let skeletonHelper: THREE.SkeletonHelper | null = null
let mixer: THREE.AnimationMixer | null = null
let blinkMixer: THREE.AnimationMixer | null = null
let blinkOverlayAction: THREE.AnimationAction | null = null
let clipMap = new Map<string, THREE.AnimationClip>()
let activeAction: THREE.AnimationAction | null = null
let activeClipName: string | null = null
let pendingNextClip: { name: string, loopMode: LoopMode } | null = null
let isPlaying = true
let currentLoadToken = 0

let rafId = 0
let resizeObserver: ResizeObserver | null = null
let lastFrameTime = 0
let fpsFrameCount = 0
let fpsLastUpdate = 0
let lastHudEmit = 0

// Camera framing metrics derived from loaded model
let modelHeight = 2.0
let modelCenterY = 1.0
let modelDistance = 4.6

const BG_THEMES: Record<BackgroundPreset, { bg: string, floor: string, gridA: string, gridB: string, shadowOpacity: number }> = {
  cream: { bg: '#f2ece2', floor: '#ebe2d5', gridA: '#c9bba8', gridB: '#ddd2c3', shadowOpacity: 0.16 },
  mist: { bg: '#e8ebef', floor: '#dde2e8', gridA: '#aeb7c2', gridB: '#cdd4dc', shadowOpacity: 0.18 },
  dark: { bg: '#202026', floor: '#2a2a33', gridA: '#4b4b5a', gridB: '#363642', shadowOpacity: 0.4 },
  sky: { bg: '#e3eff6', floor: '#d6e5ee', gridA: '#9eb8c9', gridB: '#c3d6e2', shadowOpacity: 0.16 }
}

const LIGHT_PRESETS: Record<LightingPreset, {
  hemiSky: string
  hemiGround: string
  hemiInt: number
  keyColor: string
  keyInt: number
  keyPos: [number, number, number]
  fillColor: string
  fillInt: number
  fillPos: [number, number, number]
  rimColor: string
  rimInt: number
  rimPos: [number, number, number]
  envInt: number
}> = {
  studio: {
    hemiSky: '#fffdf8',
    hemiGround: '#d8c8b6',
    hemiInt: 0.95,
    keyColor: '#fff6ea',
    keyInt: 1.9,
    keyPos: [3.2, 5.4, 4.2],
    fillColor: '#e8f0fa',
    fillInt: 0.7,
    fillPos: [-3.8, 2.8, 2.5],
    rimColor: '#ffe9d6',
    rimInt: 0.85,
    rimPos: [-1.5, 4.0, -4.5],
    envInt: 0.65
  },
  daylight: {
    hemiSky: '#f0f7ff',
    hemiGround: '#d9ccb8',
    hemiInt: 1.15,
    keyColor: '#fff1d6',
    keyInt: 2.35,
    keyPos: [5.0, 6.2, 3.0],
    fillColor: '#cfe4ff',
    fillInt: 0.65,
    fillPos: [-4.0, 3.2, 2.2],
    rimColor: '#ffffff',
    rimInt: 0.55,
    rimPos: [0, 3.5, -4.8],
    envInt: 0.75
  },
  rim: {
    hemiSky: '#b7c7df',
    hemiGround: '#40383a',
    hemiInt: 0.55,
    keyColor: '#ffe2c6',
    keyInt: 1.5,
    keyPos: [2.6, 4.0, 3.5],
    fillColor: '#90b4f8',
    fillInt: 0.85,
    fillPos: [-3.6, 2.4, 1.8],
    rimColor: '#ffd4a8',
    rimInt: 2.1,
    rimPos: [-1.2, 3.8, -4.2],
    envInt: 0.45
  }
}

function initScene() {
  const mount = mountRef.value
  if (!mount) return

  const width = Math.max(mount.clientWidth, 1)
  const height = Math.max(mount.clientHeight, 1)

  scene = new THREE.Scene()

  camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 100)
  camera.position.set(1.8, 1.65, 4.3)

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance'
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(width, height)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  mount.innerHTML = ''
  mount.appendChild(renderer.domElement)

  // PMREM studio environment for plush sheen & eye speculars
  pmremGenerator = new THREE.PMREMGenerator(renderer)
  envRenderTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04)
  scene.environment = envRenderTarget.texture

  // Lights
  hemiLight = new THREE.HemisphereLight('#fffdf8', '#d8c8b6', 0.95)
  scene.add(hemiLight)

  keyLight = new THREE.DirectionalLight('#fff6ea', 1.9)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(2048, 2048)
  keyLight.shadow.camera.near = 0.5
  keyLight.shadow.camera.far = 20
  keyLight.shadow.camera.left = -3.2
  keyLight.shadow.camera.right = 3.2
  keyLight.shadow.camera.top = 3.6
  keyLight.shadow.camera.bottom = -2.2
  keyLight.shadow.bias = -0.0005
  keyLight.shadow.normalBias = 0.02
  keyLight.shadow.radius = 3.5
  scene.add(keyLight)

  fillLight = new THREE.DirectionalLight('#e8f0fa', 0.7)
  scene.add(fillLight)

  rimLight = new THREE.DirectionalLight('#ffe9d6', 0.85)
  scene.add(rimLight)

  // Studio floor pedestal + shadow receiver + grid
  const discGeo = new THREE.CircleGeometry(4.5, 64)
  const discMat = new THREE.MeshStandardMaterial({
    color: '#ebe2d5',
    roughness: 0.95,
    metalness: 0.0
  })
  floorDisc = new THREE.Mesh(discGeo, discMat)
  floorDisc.rotation.x = -Math.PI / 2
  floorDisc.position.y = -0.002
  floorDisc.receiveShadow = true
  scene.add(floorDisc)

  const shadowGeo = new THREE.PlaneGeometry(16, 16)
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.16 })
  floorShadow = new THREE.Mesh(shadowGeo, shadowMat)
  floorShadow.rotation.x = -Math.PI / 2
  floorShadow.position.y = 0
  floorShadow.receiveShadow = true
  scene.add(floorShadow)

  gridHelper = new THREE.GridHelper(8, 16, '#c9bba8', '#ddd2c3')
  gridHelper.position.y = 0.001
  gridHelper.visible = props.showGrid
  scene.add(gridHelper)

  // Orbit controls
  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.06
  controls.target.set(0, 1.0, 0)
  controls.minDistance = 1.2
  controls.maxDistance = 14
  controls.maxPolarAngle = Math.PI / 2 - 0.015
  controls.autoRotate = props.autoRotate
  controls.autoRotateSpeed = 1.6
  controls.update()

  applyBackgroundPreset(props.backgroundPreset)
  applyLightingPreset(props.lightingPreset)

  resizeObserver = new ResizeObserver(() => handleResize())
  resizeObserver.observe(mount)

  lastFrameTime = performance.now()
  fpsLastUpdate = lastFrameTime
  animate(lastFrameTime)
}

function handleResize() {
  if (!mountRef.value || !renderer || !camera) return
  const width = Math.max(mountRef.value.clientWidth, 1)
  const height = Math.max(mountRef.value.clientHeight, 1)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  renderer.setSize(width, height)
}

function applyBackgroundPreset(preset: BackgroundPreset) {
  if (!scene) return
  const theme = BG_THEMES[preset]
  const bgColor = new THREE.Color(theme.bg)
  scene.background = bgColor
  scene.fog = new THREE.Fog(bgColor, 11, 24)

  if (floorDisc) {
    const mat = floorDisc.material as THREE.MeshStandardMaterial
    mat.color.set(theme.floor)
  }

  if (floorShadow) {
    const mat = floorShadow.material as THREE.ShadowMaterial
    mat.opacity = theme.shadowOpacity
  }

  if (gridHelper) {
    const wasVisible = gridHelper.visible
    scene.remove(gridHelper)
    gridHelper.geometry.dispose()
    const materials = Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material]
    materials.forEach(m => m.dispose())
    gridHelper = new THREE.GridHelper(8, 16, theme.gridA, theme.gridB)
    gridHelper.position.y = 0.001
    gridHelper.visible = wasVisible
    scene.add(gridHelper)
  }
}

function applyLightingPreset(preset: LightingPreset) {
  const cfg = LIGHT_PRESETS[preset]
  if (hemiLight) {
    hemiLight.color.set(cfg.hemiSky)
    hemiLight.groundColor.set(cfg.hemiGround)
    hemiLight.intensity = cfg.hemiInt
  }
  if (keyLight) {
    keyLight.color.set(cfg.keyColor)
    keyLight.intensity = cfg.keyInt
    keyLight.position.set(...cfg.keyPos)
  }
  if (fillLight) {
    fillLight.color.set(cfg.fillColor)
    fillLight.intensity = cfg.fillInt
    fillLight.position.set(...cfg.fillPos)
  }
  if (rimLight) {
    rimLight.color.set(cfg.rimColor)
    rimLight.intensity = cfg.rimInt
    rimLight.position.set(...cfg.rimPos)
  }
  if (scene) {
    scene.environmentIntensity = cfg.envInt
  }
}

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh
      mesh.geometry?.dispose()
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      mats.forEach((mat) => {
        if (!mat) return
        // Dispose any texture properties owned by this material
        for (const value of Object.values(mat)) {
          if (value && typeof value === 'object' && (value as THREE.Texture).isTexture) {
            (value as THREE.Texture).dispose()
          }
        }
        mat.dispose()
      })
    }
  })
}

function clearModel() {
  if (mixer) {
    mixer.stopAllAction()
    if (modelRoot) mixer.uncacheRoot(modelRoot)
    mixer = null
  }
  if (blinkMixer) {
    blinkMixer.stopAllAction()
    if (modelRoot) blinkMixer.uncacheRoot(modelRoot)
    blinkMixer = null
  }
  blinkOverlayAction = null
  activeAction = null
  activeClipName = null
  pendingNextClip = null
  clipMap.clear()

  if (skeletonHelper && scene) {
    scene.remove(skeletonHelper)
    skeletonHelper.dispose()
    skeletonHelper = null
  }

  if (modelRoot && scene) {
    scene.remove(modelRoot)
    disposeObjectTree(modelRoot)
    modelRoot = null
  }

  stats.value = null
  emit('clip-changed', null)
  emit('clips-loaded', [])
}

function applyWireframe(enabled: boolean) {
  if (!modelRoot) return
  modelRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      mats.forEach((mat) => {
        if ('wireframe' in mat) {
          (mat as THREE.MeshStandardMaterial).wireframe = enabled
        }
      })
    }
  })
}

function loadModel(url: string) {
  if (!scene) return
  const token = ++currentLoadToken
  isLoading.value = true
  loadProgress.value = 0
  errorMessage.value = null

  clearModel()

  const loader = new GLTFLoader()
  loader.load(
    url,
    (gltf) => {
      if (token !== currentLoadToken || !scene) {
        disposeObjectTree(gltf.scene)
        return
      }

      const loadedScene = gltf.scene
      let meshCount = 0
      let jointCount = 0
      let triangleCount = 0

      loadedScene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh
          meshCount++
          mesh.castShadow = true
          mesh.receiveShadow = true
          mesh.frustumCulled = false

          const geom = mesh.geometry
          if (geom) {
            if (geom.index) {
              triangleCount += Math.round(geom.index.count / 3)
            } else if (geom.attributes.position) {
              triangleCount += Math.round(geom.attributes.position.count / 3)
            }
          }
        }
        if ((obj as THREE.Bone).isBone) {
          jointCount++
        }
      })

      // Normalize placement: center X/Z and place bottom on y = 0
      const box = new THREE.Box3().setFromObject(loadedScene)
      const size = new THREE.Vector3()
      const center = new THREE.Vector3()
      box.getSize(size)
      box.getCenter(center)

      const wrapper = new THREE.Group()
      wrapper.add(loadedScene)

      // Scale down/up only if model is way too huge or tiny
      let scaleFactor = 1
      if (size.y > 0.001 && (size.y > 5 || size.y < 0.4)) {
        scaleFactor = 2.0 / size.y
        loadedScene.scale.setScalar(scaleFactor)
        box.setFromObject(loadedScene)
        box.getSize(size)
        box.getCenter(center)
      }

      loadedScene.position.set(-center.x, -box.min.y, -center.z)
      wrapper.updateMatrixWorld(true)

      scene.add(wrapper)
      modelRoot = wrapper

      modelHeight = Math.max(size.y, 0.8)
      modelCenterY = modelHeight * 0.5
      modelDistance = Math.max(modelHeight * 2.15, 2.8)

      // Apply wireframe state if enabled
      applyWireframe(props.wireframe)

      // Setup skeleton helper if bones exist
      if (jointCount > 0) {
        skeletonHelper = new THREE.SkeletonHelper(wrapper)
        skeletonHelper.visible = props.showSkeleton
        scene.add(skeletonHelper)
      }

      // Setup AnimationMixer
      mixer = new THREE.AnimationMixer(wrapper)
      mixer.addEventListener('finished', () => {
        if (pendingNextClip) {
          const next = pendingNextClip
          pendingNextClip = null
          playClip(next.name, { loopMode: next.loopMode, fade: props.crossfade })
          return
        }
        if (props.loopMode === 'once-idle' && activeClipName !== 'Idle' && clipMap.has('Idle')) {
          playClip('Idle', { loopMode: 'repeat', fade: props.crossfade })
          return
        }
        isPlaying = false
        emitPlaybackSnapshot()
      })

      const clipsInfo: ClipInfo[] = gltf.animations.map((clip) => {
        clipMap.set(clip.name, clip)
        return {
          name: clip.name,
          duration: clip.duration
        }
      })

      // Setup isolated Blink overlay mixer if Blink clip exists
      const blinkClip = clipMap.get('Blink')
      if (blinkClip) {
        const blinkTracks = blinkClip.tracks.filter(t => t.name.startsWith('Blink.'))
        if (blinkTracks.length > 0) {
          const filteredBlink = new THREE.AnimationClip('Blink_Overlay', blinkClip.duration, blinkTracks)
          blinkMixer = new THREE.AnimationMixer(wrapper)
          blinkOverlayAction = blinkMixer.clipAction(filteredBlink)
          blinkOverlayAction.setLoop(THREE.LoopOnce, 1)
          blinkOverlayAction.clampWhenFinished = false
        }
      }

      const modelStats: ModelStats = {
        meshes: meshCount,
        joints: jointCount,
        clips: clipsInfo.length,
        triangles: triangleCount
      }
      stats.value = modelStats

      emit('stats-loaded', modelStats)
      emit('clips-loaded', clipsInfo)

      setCameraPreset('threeQuarter')

      // Start with Idle if present, otherwise first clip
      if (clipsInfo.length > 0) {
        const preferred = clipMap.has('Idle') ? 'Idle' : clipsInfo[0]!.name
        playClip(preferred, { loopMode: 'repeat', fade: 0 })
      }

      loadProgress.value = 100
      isLoading.value = false
      emit('ready')
    },
    (event) => {
      if (token !== currentLoadToken) return
      if (event.lengthComputable && event.total > 0) {
        loadProgress.value = Math.min(99, (event.loaded / event.total) * 100)
      } else {
        loadProgress.value = Math.min(90, loadProgress.value + 5)
      }
    },
    (err) => {
      if (token !== currentLoadToken) return
      console.error('[MuseViewer] GLTF load error:', err)
      const msg = err instanceof Error ? err.message : '無法解析此 3D 模型檔案'
      errorMessage.value = msg
      isLoading.value = false
      emit('error', msg)
    }
  )
}

function playClip(
  clipName: string,
  options?: { loopMode?: LoopMode, fade?: number, nextClip?: { name: string, loopMode: LoopMode } | null }
) {
  if (!mixer) return
  const clip = clipMap.get(clipName)
  if (!clip) return

  const mode = options?.loopMode ?? props.loopMode
  const fade = options?.fade ?? props.crossfade
  pendingNextClip = options?.nextClip ?? null

  const nextAction = mixer.clipAction(clip)
  nextAction.reset()
  nextAction.enabled = true
  nextAction.setEffectiveWeight(1)
  nextAction.setEffectiveTimeScale(props.speed)

  if (mode === 'repeat') {
    nextAction.setLoop(THREE.LoopRepeat, Infinity)
    nextAction.clampWhenFinished = false
  } else {
    nextAction.setLoop(THREE.LoopOnce, 1)
    nextAction.clampWhenFinished = true
  }

  if (activeAction && activeAction !== nextAction && fade > 0) {
    nextAction.play()
    activeAction.crossFadeTo(nextAction, fade, true)
  } else {
    if (activeAction && activeAction !== nextAction) {
      activeAction.stop()
    }
    nextAction.play()
  }

  activeAction = nextAction
  activeClipName = clipName
  isPlaying = true
  mixer.timeScale = 1

  emit('clip-changed', clipName)
  emitPlaybackSnapshot()
}

function playSequence(firstClip: string, thenClip: string, thenLoop: LoopMode = 'repeat') {
  if (!clipMap.has(firstClip)) return
  if (!clipMap.has(thenClip)) {
    playClip(firstClip, { loopMode: 'once' })
    return
  }
  playClip(firstClip, {
    loopMode: 'once',
    fade: props.crossfade,
    nextClip: { name: thenClip, loopMode: thenLoop }
  })
}

function triggerBlink() {
  if (!blinkOverlayAction) {
    if (clipMap.has('Blink')) {
      playClip('Blink', { loopMode: 'once-idle' })
    }
    return
  }
  blinkOverlayAction.reset()
  blinkOverlayAction.enabled = true
  blinkOverlayAction.setEffectiveWeight(1)
  blinkOverlayAction.play()
}

function togglePlay(): boolean {
  if (!activeAction && clipMap.size > 0) {
    const fallback = clipMap.has('Idle') ? 'Idle' : Array.from(clipMap.keys())[0]!
    playClip(fallback, { loopMode: props.loopMode, fade: 0 })
    return true
  }
  isPlaying = !isPlaying
  emitPlaybackSnapshot()
  return isPlaying
}

function stopAnimation() {
  pendingNextClip = null
  if (mixer) {
    mixer.stopAllAction()
  }
  activeAction = null
  activeClipName = null
  isPlaying = false
  emit('clip-changed', null)
  emitPlaybackSnapshot()
}

function seek(time: number) {
  if (!activeAction || !mixer) return
  const clip = activeAction.getClip()
  const clamped = Math.max(0, Math.min(time, clip.duration))
  activeAction.time = clamped
  activeAction.paused = false
  mixer.update(0)
  emitPlaybackSnapshot()
}

function setCameraPreset(preset: CameraPreset) {
  if (!camera || !controls) return
  const d = modelDistance
  const y = modelCenterY

  switch (preset) {
    case 'front':
      camera.position.set(0, y + 0.12, d)
      controls.target.set(0, y, 0)
      break
    case 'threeQuarter':
      camera.position.set(d * 0.48, y + modelHeight * 0.22, d * 0.88)
      controls.target.set(0, y, 0)
      break
    case 'side':
      camera.position.set(d, y + 0.12, 0)
      controls.target.set(0, y, 0)
      break
    case 'back':
      camera.position.set(0, y + 0.16, -d)
      controls.target.set(0, y, 0)
      break
    case 'closeup':
      camera.position.set(d * 0.18, y + modelHeight * 0.26, d * 0.56)
      controls.target.set(0, y + modelHeight * 0.16, 0)
      break
  }

  controls.update()
}

function resetCamera() {
  setCameraPreset('threeQuarter')
}

function reloadDefault() {
  loadModel(props.modelUrl)
}

function emitPlaybackSnapshot() {
  if (!activeAction || !activeClipName) {
    emit('playback-update', {
      clipName: null,
      currentTime: 0,
      duration: 0,
      isPlaying: false
    })
    return
  }
  const clip = activeAction.getClip()
  emit('playback-update', {
    clipName: activeClipName,
    currentTime: Math.min(activeAction.time, clip.duration),
    duration: clip.duration,
    isPlaying
  })
}

function animate(now: number) {
  rafId = requestAnimationFrame(animate)

  const delta = Math.min((now - lastFrameTime) / 1000, 0.05)
  lastFrameTime = now

  // FPS measurement
  fpsFrameCount++
  if (now - fpsLastUpdate >= 600) {
    fps.value = Math.round((fpsFrameCount * 1000) / (now - fpsLastUpdate))
    fpsFrameCount = 0
    fpsLastUpdate = now
  }

  if (mixer && isPlaying) {
    mixer.update(delta)
  }

  if (blinkMixer) {
    blinkMixer.update(delta)
  }

  if (controls) {
    controls.autoRotate = props.autoRotate
    controls.update()
  }

  if (renderer && scene && camera) {
    renderer.render(scene, camera)
  }

  if (now - lastHudEmit >= 60) {
    lastHudEmit = now
    emitPlaybackSnapshot()
  }
}

function onDragOver(e: DragEvent) {
  if (e.dataTransfer?.types?.includes('Files')) {
    isDragOver.value = true
  }
}

function onDragLeave(e: DragEvent) {
  const rect = containerRef.value?.getBoundingClientRect()
  if (
    rect &&
    e.clientX > rect.left &&
    e.clientX < rect.right &&
    e.clientY > rect.top &&
    e.clientY < rect.bottom
  ) {
    return
  }
  isDragOver.value = false
}

function onDrop(e: DragEvent) {
  isDragOver.value = false
  const file = e.dataTransfer?.files?.[0]
  if (!file) return
  if (/\.(glb|gltf)$/i.test(file.name)) {
    emit('file-dropped', file)
  }
}

watch(() => props.modelUrl, (newUrl) => {
  if (newUrl) loadModel(newUrl)
})

watch(() => props.backgroundPreset, (preset) => applyBackgroundPreset(preset))
watch(() => props.lightingPreset, (preset) => applyLightingPreset(preset))
watch(() => props.showGrid, (val) => {
  if (gridHelper) gridHelper.visible = val
})
watch(() => props.showSkeleton, (val) => {
  if (skeletonHelper) skeletonHelper.visible = val
})
watch(() => props.wireframe, (val) => applyWireframe(val))
watch(() => props.speed, (val) => {
  if (activeAction) activeAction.setEffectiveTimeScale(val)
})
watch(() => props.loopMode, (mode) => {
  if (!activeAction) return
  if (mode === 'repeat') {
    activeAction.setLoop(THREE.LoopRepeat, Infinity)
    activeAction.clampWhenFinished = false
    if (!isPlaying) {
      isPlaying = true
      activeAction.play()
    }
  } else {
    activeAction.setLoop(THREE.LoopOnce, 1)
    activeAction.clampWhenFinished = true
  }
})

onMounted(() => {
  initScene()
  loadModel(props.modelUrl)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()
  clearModel()
  controls?.dispose()

  if (floorDisc) {
    floorDisc.geometry.dispose()
    ;(floorDisc.material as THREE.Material).dispose()
  }
  if (floorShadow) {
    floorShadow.geometry.dispose()
    ;(floorShadow.material as THREE.Material).dispose()
  }
  if (gridHelper) {
    gridHelper.geometry.dispose()
    const mats = Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material]
    mats.forEach(m => m.dispose())
  }

  envRenderTarget?.dispose()
  pmremGenerator?.dispose()
  renderer?.dispose()
})

defineExpose({
  playClip,
  playSequence,
  triggerBlink,
  togglePlay,
  stopAnimation,
  seek,
  setCameraPreset,
  resetCamera
})
</script>

<style scoped>
.muse-viewer {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 460px;
  overflow: hidden;
  background: #f2ece2;
}

.viewer-canvas-mount {
  width: 100%;
  height: 100%;
  display: block;
}

.viewer-canvas-mount :deep(canvas) {
  display: block;
  width: 100%;
  height: 100%;
  outline: none;
}

.viewer-overlay {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(242, 236, 226, 0.86);
  backdrop-filter: blur(8px);
  padding: 20px;
}

.drag-overlay {
  background: rgba(217, 123, 89, 0.18);
  border: 2px dashed var(--accent);
}

.loading-card,
.error-card,
.drag-card {
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 24px 28px;
  box-shadow: var(--shadow-md);
  text-align: center;
  max-width: 340px;
  width: 100%;
}

.spinner {
  width: 32px;
  height: 32px;
  margin: 0 auto 12px;
  border-radius: 50%;
  border: 3px solid var(--bg-subtle);
  border-top-color: var(--accent);
  animation: spin 0.85s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.loading-title,
.error-title {
  font-weight: 700;
  font-size: 0.98rem;
  margin-bottom: 10px;
}

.error-detail {
  font-size: 0.85rem;
  color: var(--text-muted);
  margin-bottom: 16px;
}

.progress-track {
  width: 100%;
  height: 6px;
  background: var(--bg-subtle);
  border-radius: 999px;
  overflow: hidden;
  margin-bottom: 6px;
}

.progress-fill {
  height: 100%;
  background: var(--accent);
  transition: width 0.2s ease;
}

.progress-text {
  font-size: 0.78rem;
  color: var(--text-soft);
  font-variant-numeric: tabular-nums;
}

.hud {
  position: absolute;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}

.hud-top-left {
  top: 14px;
  left: 14px;
}

.hud-top-right {
  top: 14px;
  right: 14px;
  pointer-events: auto;
}

.hud-bottom-left {
  bottom: 14px;
  left: 14px;
}

.hud-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(255, 253, 249, 0.86);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(42, 36, 32, 0.08);
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text);
  box-shadow: var(--shadow-sm);
}

.hud-chip-muted {
  color: var(--text-muted);
  font-weight: 500;
}

.tabular {
  font-variant-numeric: tabular-nums;
}

.hud-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--success);
}

.hud-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(255, 253, 249, 0.88);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(42, 36, 32, 0.12);
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text);
  cursor: pointer;
  box-shadow: var(--shadow-sm);
  transition: background-color 0.15s ease;
}

.hud-btn:hover {
  background: #fff;
}

.hud-hint {
  font-size: 0.74rem;
  color: rgba(42, 36, 32, 0.78);
  background: rgba(255, 253, 249, 0.78);
  backdrop-filter: blur(8px);
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid rgba(42, 36, 32, 0.06);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
