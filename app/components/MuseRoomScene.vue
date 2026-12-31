<template>
  <div ref="containerRef" class="room-stage">
    <div ref="mountRef" class="room-canvas-mount" />

    <!-- Loading Overlay -->
    <Transition name="fade">
      <div v-if="isLoading" class="room-overlay">
        <div class="loading-card">
          <div class="spinner" />
          <p class="loading-title">正在佈置 Muse 的房間...</p>
          <p class="loading-sub">{{ loadingLabel }}</p>
          <div class="progress-track">
            <div class="progress-fill" :style="{ width: `${loadProgress}%` }" />
          </div>
          <span class="progress-text">{{ Math.round(loadProgress) }}%</span>
        </div>
      </div>
    </Transition>

    <!-- Error Overlay -->
    <Transition name="fade">
      <div v-if="errorMessage && !isLoading" class="room-overlay">
        <div class="error-card">
          <p class="error-title">房間載入失敗</p>
          <p class="error-detail">{{ errorMessage }}</p>
          <button type="button" class="retry-btn" @click="reloadScene">
            重新載入
          </button>
        </div>
      </div>
    </Transition>

    <!-- Top-Left Status Chips -->
    <div v-if="!isLoading && !errorMessage" class="hud hud-top-left">
      <span class="hud-chip">
        <span class="hud-dot" :class="`state-${currentActionLabel}`" />
        Muse · {{ actionDisplayText }}
      </span>
      <span v-if="fps > 0" class="hud-chip hud-chip-muted tabular">
        {{ fps }} FPS
      </span>
    </div>

    <!-- Proximity Interaction Prompt -->
    <Transition name="pop">
      <button
        v-if="!isLoading && !errorMessage && nearbySpot"
        type="button"
        class="interact-pill"
        :class="{ 'is-occupied': nearbySpot.isOccupied }"
        @click="triggerNearbySpot"
      >
        <span class="interact-key">E</span>
        <span v-if="nearbySpot.icon" aria-hidden="true">{{ nearbySpot.icon }}</span>
        <span>{{ nearbySpot.label }}</span>
      </button>
    </Transition>

    <!-- Bottom-Left Hint -->
    <div v-if="!isLoading && !errorMessage" class="hud hud-bottom-left">
      <span class="hud-hint">
        WASD / 方向鍵移動 · Shift 跑步 · Space 跳躍 · 點擊椅子/床/書架直接互動 · 拖曳旋轉視角
      </span>
    </div>

    <!-- Mobile / Touch D-Pad (shown on narrow/touch screens) -->
    <div v-if="!isLoading && !errorMessage" class="touch-pad" aria-label="方向控制">
      <button type="button" class="pad-btn pad-up" aria-label="往前" @pointerdown.prevent="setVirtualKey('up', true)" @pointerup="setVirtualKey('up', false)" @pointerleave="setVirtualKey('up', false)" @pointercancel="setVirtualKey('up', false)">▲</button>
      <div class="pad-mid">
        <button type="button" class="pad-btn" aria-label="往左" @pointerdown.prevent="setVirtualKey('left', true)" @pointerup="setVirtualKey('left', false)" @pointerleave="setVirtualKey('left', false)" @pointercancel="setVirtualKey('left', false)">◀</button>
        <button type="button" class="pad-btn pad-jump" aria-label="跳躍" @pointerdown.prevent="triggerJump">⤒</button>
        <button type="button" class="pad-btn" aria-label="往右" @pointerdown.prevent="setVirtualKey('right', true)" @pointerup="setVirtualKey('right', false)" @pointerleave="setVirtualKey('right', false)" @pointercancel="setVirtualKey('right', false)">▶</button>
      </div>
      <button type="button" class="pad-btn pad-down" aria-label="往後" @pointerdown.prevent="setVirtualKey('down', true)" @pointerup="setVirtualKey('down', false)" @pointerleave="setVirtualKey('down', false)" @pointercancel="setVirtualKey('down', false)">▼</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import {
  InteractionController,
  InteractionRegistry,
  MUSE_POSE_PROFILE,
  ROOM_INTERACTION_SPECS,
  type InteractableSummary,
  type InteractionAnchorSpec,
  type InteractionAnimationRequest,
  type InteractionPhase,
  type RegisteredAnchor
} from '~/interaction'

export type TimeOfDay = 'morning' | 'day' | 'sunset' | 'night'
export type CameraMode = 'orbit' | 'follow'

export interface NearbySpot {
  id: string
  label: string
  icon?: string
  action: string
  isOccupied?: boolean
}

interface CollisionBox {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  name: string
}

interface FurniturePlacement {
  id: string
  file: string
  x: number
  z: number
  y?: number
  rotationY?: number
  scale?: number
  alignToFloor?: boolean
  collide?: boolean
  collidePadding?: number
  collideName?: string
  emissiveWarm?: boolean
  castShadow?: boolean
  receiveShadow?: boolean
  /** Optional inline interaction anchors (alternative to ROOM_INTERACTION_SPECS or GLB userData). */
  interactions?: InteractionAnchorSpec[]
}

const props = withDefaults(defineProps<{
  timeOfDay?: TimeOfDay
  cameraMode?: CameraMode
  moveSpeed?: number
  showCollisionDebug?: boolean
  lampOn?: boolean
}>(), {
  timeOfDay: 'day',
  cameraMode: 'orbit',
  moveSpeed: 2.35,
  showCollisionDebug: false,
  lampOn: false
})

const emit = defineEmits<{
  'ready': []
  'state-change': [state: string]
  'position-change': [pos: { x: number, z: number }]
  'nearby-change': [spot: NearbySpot | null]
  'clips-ready': [names: string[]]
  'interactables-change': [items: InteractableSummary[]]
  'active-interaction-change': [active: InteractableSummary | null]
}>()

const containerRef = ref<HTMLElement | null>(null)
const mountRef = ref<HTMLElement | null>(null)

const isLoading = ref(true)
const loadProgress = ref(0)
const loadingLabel = ref('準備 3D 場景...')
const errorMessage = ref<string | null>(null)
const fps = ref(0)
const currentActionLabel = ref<string>('Idle')
const nearbySpot = ref<NearbySpot | null>(null)

// Room dimensions (in meters)
const ROOM_W = 6.0 // X: -3.0 .. +3.0
const ROOM_D = 5.2 // Z: -2.6 .. +2.6
const ROOM_H = 2.95
const WALL_T = 0.14
const MUSE_RADIUS = 0.28
const MUSE_SCALE = 0.52

// Window opening on Left wall (X = -3.0)
const WIN_Z = -0.15
const WIN_W = 2.0
const WIN_Y_MIN = 0.86
const WIN_Y_MAX = 2.36

// Action display mapping
const ACTION_LABELS: Record<string, string> = {
  Idle: '發呆中',
  Walk: '散步中',
  Run: '小跑步',
  Jump: '跳躍中',
  Sleep: '睡覺中 Zzz',
  Sit_Down: '坐下中',
  Sit_Idle: '坐著休息',
  Stand_Up: '站起來',
  Wave: '揮揮手',
  Happy: '超開心',
  Stretch: '伸懶腰',
  Curious: '好奇張望',
  Shy: '害羞中',
  Nod: '點點頭',
  Bounce: '彈跳中',
  Raise_Hand: '舉手手',
  Head_Tilt: '歪頭想',
  Sad: '小難過'
}

const actionDisplayText = computed(() => ACTION_LABELS[currentActionLabel.value] ?? currentActionLabel.value)

// Curated Polyfork assets (from open-plan-b2ebd3 & companion kits)
const ROOM_FURNITURE: FurniturePlacement[] = [
  // Floor rug (center cozy zone)
  {
    id: 'rug',
    file: '/models/room/wool-rug-ab2bd1.glb',
    x: -0.05,
    z: 0.45,
    y: 0.004,
    rotationY: Math.PI / 2,
    scale: 1.0,
    alignToFloor: true,
    collide: false,
    castShadow: false,
    receiveShadow: true
  },
  // Bed (back-right corner, headboard against back wall Z = -2.6)
  {
    id: 'bed',
    file: '/models/room/bed-6e10e8.glb',
    x: 1.52,
    z: -1.42,
    rotationY: 0,
    scale: 1.0,
    alignToFloor: true,
    collide: true,
    collidePadding: 0.04,
    collideName: 'bed'
  },
  // Bedside table (next to bed)
  {
    id: 'nightstand',
    file: '/models/room/bedside-table-3f2b80.glb',
    x: 0.36,
    z: -2.28,
    rotationY: 0,
    scale: 1.0,
    alignToFloor: true,
    collide: true,
    collidePadding: 0.03,
    collideName: 'nightstand'
  },
  // Table lamp on bedside table
  {
    id: 'table-lamp',
    file: '/models/room/table-lamp-e25998.glb',
    x: 0.36,
    z: -2.28,
    y: 0.55,
    rotationY: 0.3,
    scale: 0.95,
    alignToFloor: true,
    collide: false,
    emissiveWarm: true
  },
  // Alcove bookcase (along back wall left-center)
  {
    id: 'bookcase',
    file: '/models/room/alcove-bookcase-83894d.glb',
    x: -1.05,
    z: -2.26,
    rotationY: 0,
    scale: 1.0,
    alignToFloor: true,
    collide: true,
    collidePadding: 0.04,
    collideName: 'bookcase'
  },
  // Floor houseplant (sunny back-left corner)
  {
    id: 'plant',
    file: '/models/room/floor-houseplant-8fad17.glb',
    x: -2.42,
    z: -2.02,
    rotationY: 0.6,
    scale: 1.0,
    alignToFloor: true,
    collide: true,
    collidePadding: -0.05,
    collideName: 'plant'
  },
  // Office desk (under the sunlit window on left wall)
  {
    id: 'desk',
    file: '/models/room/office-desk-021eb3.glb',
    x: -2.56,
    z: -0.15,
    rotationY: Math.PI / 2,
    scale: 1.0,
    alignToFloor: true,
    collide: true,
    collidePadding: 0.04,
    collideName: 'desk'
  },
  // Desk monitor
  {
    id: 'monitor',
    file: '/models/room/desk-monitor-32cfce.glb',
    x: -2.68,
    z: -0.15,
    y: 0.75,
    rotationY: Math.PI / 2,
    scale: 0.96,
    alignToFloor: true,
    collide: false
  },
  // Desk keyboard
  {
    id: 'keyboard',
    file: '/models/room/desk-keyboard-6cd4d9.glb',
    x: -2.42,
    z: -0.15,
    y: 0.75,
    rotationY: Math.PI / 2,
    scale: 1.0,
    alignToFloor: true,
    collide: false
  },
  // Desk mouse
  {
    id: 'mouse',
    file: '/models/room/desk-mouse-2c7d42.glb',
    x: -2.42,
    z: -0.52,
    y: 0.75,
    rotationY: Math.PI / 2,
    scale: 1.0,
    alignToFloor: true,
    collide: false
  },
  // Office mug
  {
    id: 'mug',
    file: '/models/room/office-mug-8afee0.glb',
    x: -2.52,
    z: 0.34,
    y: 0.75,
    rotationY: 0.8,
    scale: 1.0,
    alignToFloor: true,
    collide: false
  },
  // Book stack on desk
  {
    id: 'books-desk',
    file: '/models/room/exercise-book-stack-266d9d.glb',
    x: -2.68,
    z: -0.66,
    y: 0.75,
    rotationY: Math.PI / 2 + 0.25,
    scale: 1.0,
    alignToFloor: true,
    collide: false
  },
  // Office chair tucked in front of desk
  {
    id: 'chair',
    file: '/models/room/office-chair-7c9874.glb',
    x: -1.86,
    z: -0.15,
    rotationY: -Math.PI / 2 + 0.28,
    scale: 1.0,
    alignToFloor: true,
    collide: true,
    collidePadding: -0.02,
    collideName: 'chair'
  },
  // Curtain panel (north/back side of window)
  {
    id: 'curtain-l',
    file: '/models/room/curtain-panel-ee2ed9.glb',
    x: -2.84,
    z: -1.16,
    y: 0.02,
    rotationY: Math.PI / 2,
    scale: 1.02,
    alignToFloor: true,
    collide: false
  },
  // Curtain panel (south/front side of window)
  {
    id: 'curtain-r',
    file: '/models/room/curtain-panel-ee2ed9.glb',
    x: -2.84,
    z: 0.86,
    y: 0.02,
    rotationY: Math.PI / 2,
    scale: 1.02,
    alignToFloor: true,
    collide: false
  },
  // Potted cactus on window sill
  {
    id: 'cactus',
    file: '/models/room/potted-cactus-855c1d.glb',
    x: -2.97,
    z: 0.48,
    y: WIN_Y_MIN + 0.03,
    rotationY: 0.4,
    scale: 1.15,
    alignToFloor: true,
    collide: false
  },
  // Framed wall art above bed
  {
    id: 'wall-art',
    file: '/models/room/framed-wall-art-d2c8a2.glb',
    x: 1.52,
    z: -2.53,
    y: 1.48,
    rotationY: 0,
    scale: 1.12,
    alignToFloor: true,
    collide: false
  },
  // Wall clock above nightstand (offset handled natively in model)
  {
    id: 'wall-clock',
    file: '/models/room/wall-clock-05f8ff.glb',
    x: 0.36,
    z: -2.53,
    y: 1.88,
    rotationY: 0,
    scale: 1.0,
    alignToFloor: true,
    collide: false
  },
  // Arc floor lamp (back-right corner next to bed)
  {
    id: 'floor-lamp',
    file: '/models/room/arc-floor-lamp-fa0b5f.glb',
    x: 2.58,
    z: -2.18,
    rotationY: -0.65,
    scale: 1.0,
    alignToFloor: true,
    collide: true,
    collidePadding: -0.02,
    collideName: 'floor-lamp',
    emissiveWarm: true
  },
  // Woven storage basket (left-front wall corner)
  {
    id: 'basket',
    file: '/models/room/woven-storage-basket-983d80.glb',
    x: -2.48,
    z: 1.15,
    rotationY: 0.25,
    scale: 1.0,
    alignToFloor: true,
    collide: true,
    collidePadding: 0.02,
    collideName: 'basket'
  },
  // Interior door (left wall near front)
  {
    id: 'door',
    file: '/models/room/interior-door-leaf-a02f28.glb',
    x: -2.93,
    z: 1.98,
    y: 0,
    rotationY: Math.PI / 2,
    scale: 1.0,
    alignToFloor: true,
    collide: false
  }
]

// Lighting presets by Time of Day
const TIME_PRESETS: Record<TimeOfDay, {
  bg: string
  skyTop: string
  skyBottom: string
  hemiSky: string
  hemiGround: string
  hemiInt: number
  sunColor: string
  sunInt: number
  sunPos: [number, number, number]
  fillColor: string
  fillInt: number
  envInt: number
  windowGlow: string
  windowGlowInt: number
  lampAutoOn: boolean
  sunOrbColor: string
  sunOrbY: number
  showStars: boolean
}> = {
  morning: {
    bg: '#eef4fa',
    skyTop: '#8cc4f0',
    skyBottom: '#ffe7cb',
    hemiSky: '#fff8ef',
    hemiGround: '#d8c8b4',
    hemiInt: 1.05,
    sunColor: '#ffe6c2',
    sunInt: 2.35,
    sunPos: [-9.0, 5.2, 1.8],
    fillColor: '#dceeff',
    fillInt: 0.65,
    envInt: 0.72,
    windowGlow: '#fff1d9',
    windowGlowInt: 1.4,
    lampAutoOn: false,
    sunOrbColor: '#fff2cc',
    sunOrbY: 1.75,
    showStars: false
  },
  day: {
    bg: '#f2ece2',
    skyTop: '#6ab4f0',
    skyBottom: '#dff1ff',
    hemiSky: '#fffdf9',
    hemiGround: '#d8c7b2',
    hemiInt: 1.15,
    sunColor: '#fff5e2',
    sunInt: 2.55,
    sunPos: [-8.0, 7.6, 2.2],
    fillColor: '#d9ebff',
    fillInt: 0.75,
    envInt: 0.78,
    windowGlow: '#eef7ff',
    windowGlowInt: 1.2,
    lampAutoOn: false,
    sunOrbColor: '#fff8df',
    sunOrbY: 2.2,
    showStars: false
  },
  sunset: {
    bg: '#2f2730',
    skyTop: '#564778',
    skyBottom: '#ff9b6a',
    hemiSky: '#ffc7a6',
    hemiGround: '#594246',
    hemiInt: 0.72,
    sunColor: '#ff9a62',
    sunInt: 2.2,
    sunPos: [-9.5, 2.6, 0.8],
    fillColor: '#8d96d6',
    fillInt: 0.52,
    envInt: 0.42,
    windowGlow: '#ff9c6e',
    windowGlowInt: 1.5,
    lampAutoOn: true,
    sunOrbColor: '#ffbc7d',
    sunOrbY: 1.15,
    showStars: false
  },
  night: {
    bg: '#161a26',
    skyTop: '#0d1326',
    skyBottom: '#223054',
    hemiSky: '#6a82c4',
    hemiGround: '#2e2726',
    hemiInt: 0.42,
    sunColor: '#9dbbff',
    sunInt: 0.9,
    sunPos: [-8.0, 5.8, 1.5],
    fillColor: '#3e4c78',
    fillInt: 0.3,
    envInt: 0.22,
    windowGlow: '#6f93e6',
    windowGlowInt: 0.85,
    lampAutoOn: true,
    sunOrbColor: '#f5f0d8',
    sunOrbY: 1.95,
    showStars: true
  }
}

// Three.js handles (non-reactive for smooth 60fps performance)
let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let pmremGenerator: THREE.PMREMGenerator | null = null
let envRenderTarget: THREE.WebGLRenderTarget | null = null

let hemiLight: THREE.HemisphereLight | null = null
let sunLight: THREE.DirectionalLight | null = null
let fillLight: THREE.DirectionalLight | null = null
let windowBounceLight: THREE.PointLight | null = null
let tableLampLight: THREE.PointLight | null = null
let floorLampLight: THREE.PointLight | null = null

let skyMesh: THREE.Mesh | null = null
let sunOrbMesh: THREE.Mesh | null = null
let starsGroup: THREE.Group | null = null
let windowGlassMat: THREE.MeshPhysicalMaterial | null = null
let lampShadeMats: THREE.MeshStandardMaterial[] = []

let floorMesh: THREE.Mesh | null = null
let clickRingMesh: THREE.Mesh | null = null
let clickRingTimer = 0

let collisionBoxes: CollisionBox[] = []
let collisionDebugGroup: THREE.Group | null = null

// Decoupled object interaction system
const interactionRegistry = new InteractionRegistry()
let interactionController: InteractionController | null = null
let activeInteractionSummary: InteractableSummary | null = null

// Muse character state
let museRoot: THREE.Group | null = null
let musePosePivot: THREE.Group | null = null
let mixer: THREE.AnimationMixer | null = null
let overlayMixer: THREE.AnimationMixer | null = null
let clipMap = new Map<string, THREE.AnimationClip>()
let activeAction: THREE.AnimationAction | null = null
let activeClipName: string | null = null
let currentMode: 'locomotion' | 'sleep' | 'sit' | 'emote' | 'interact' = 'locomotion'
let sitTransitionTimer = 0
let emoteTimer = 0
let blinkCooldown = 3.2
let jumpCooldown = 0
let jumpVelocityY = 0
let jumpHeightY = 0
let lastHoverCheck = 0

const musePos = new THREE.Vector3(0.0, 0, 0.55)
let museYaw = 0.25
let moveTarget: THREE.Vector3 | null = null

// Input state
const keys = {
  up: false,
  down: false,
  left: false,
  right: false,
  shift: false
}

// Raycaster for click-to-move
const raycaster = new THREE.Raycaster()
const pointer = new THREE.Vector2()
let pointerDownPos = { x: 0, y: 0 }

// Loop / resize
let rafId = 0
let resizeObserver: ResizeObserver | null = null
let lastFrameTime = 0
let fpsFrameCount = 0
let fpsLastUpdate = 0
let lastPosEmit = 0
let isDisposed = false
let loadRunId = 0

const cameraForward = new THREE.Vector3()
const cameraRight = new THREE.Vector3()
const moveDir = new THREE.Vector3()
const desiredFollowOffset = new THREE.Vector3(3.4, 2.85, 3.85)
const followTargetVec = new THREE.Vector3()

function createOakFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#c8a57e'
  ctx.fillRect(0, 0, 512, 512)

  const plankH = 64
  const shades = ['#c9a57d', '#c29c73', '#cfa981', '#be976e', '#cb9f77', '#c5a078']

  for (let row = 0; row < 512 / plankH; row++) {
    const y = row * plankH
    const offset = (row % 2) * 128 + (row * 37) % 64
    for (let col = -1; col < 3; col++) {
      const x = col * 256 + offset
      const shade = shades[(row * 3 + col + 6) % shades.length]!
      ctx.fillStyle = shade
      ctx.fillRect(x, y, 256, plankH)

      // Subtle wood grain lines
      ctx.strokeStyle = 'rgba(110, 74, 42, 0.08)'
      ctx.lineWidth = 1.2
      for (let g = 0; g < 9; g++) {
        const gy = y + 6 + g * 6.5
        ctx.beginPath()
        ctx.moveTo(x, gy)
        ctx.bezierCurveTo(x + 80, gy + ((g + row) % 3) - 1, x + 170, gy - ((g + col) % 2), x + 256, gy)
        ctx.stroke()
      }

      // Plank seams
      ctx.strokeStyle = 'rgba(90, 58, 32, 0.22)'
      ctx.lineWidth = 1.5
      ctx.strokeRect(x, y, 256, plankH)
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3.2, 2.8)
  return tex
}

function createSkyTexture(top: string, bottom: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, top)
  grad.addColorStop(1, bottom)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 256)

  // Soft low-poly style clouds
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)'
  ctx.beginPath()
  ctx.arc(70, 150, 26, 0, Math.PI * 2)
  ctx.arc(98, 142, 32, 0, Math.PI * 2)
  ctx.arc(130, 152, 22, 0, Math.PI * 2)
  ctx.fill()

  ctx.beginPath()
  ctx.arc(185, 92, 18, 0, Math.PI * 2)
  ctx.arc(208, 86, 24, 0, Math.PI * 2)
  ctx.arc(230, 94, 16, 0, Math.PI * 2)
  ctx.fill()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function buildRoomArchitecture(targetScene: THREE.Scene) {
  const roomGroup = new THREE.Group()
  roomGroup.name = 'room-architecture'

  // Cozy oak plank floor
  const floorTex = createOakFloorTexture()
  const floorGeo = new THREE.BoxGeometry(ROOM_W + WALL_T, 0.16, ROOM_D + WALL_T)
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.72,
    metalness: 0.02
  })
  const floorBase = new THREE.Mesh(floorGeo, floorMat)
  floorBase.position.set(-WALL_T / 2, -0.08, -WALL_T / 2)
  floorBase.receiveShadow = true
  roomGroup.add(floorBase)

  // Invisible raycast plane right at y = 0 for click-to-move
  const clickPlaneGeo = new THREE.PlaneGeometry(ROOM_W, ROOM_D)
  const clickPlaneMat = new THREE.MeshBasicMaterial({ visible: false })
  floorMesh = new THREE.Mesh(clickPlaneGeo, clickPlaneMat)
  floorMesh.rotation.x = -Math.PI / 2
  floorMesh.position.y = 0.002
  roomGroup.add(floorMesh)

  // Warm cream plaster wall material
  const wallMat = new THREE.MeshStandardMaterial({
    color: '#f7f1e6',
    roughness: 0.92,
    metalness: 0.0
  })
  const wallOuterMat = new THREE.MeshStandardMaterial({
    color: '#e5dacb',
    roughness: 0.95
  })
  const trimMat = new THREE.MeshStandardMaterial({
    color: '#fffaf2',
    roughness: 0.65
  })
  const woodFrameMat = new THREE.MeshStandardMaterial({
    color: '#8f6746',
    roughness: 0.6
  })

  // Back wall (Z = -ROOM_D/2)
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(ROOM_W + WALL_T, ROOM_H, WALL_T),
    wallMat
  )
  backWall.position.set(-WALL_T / 2, ROOM_H / 2, -ROOM_D / 2 - WALL_T / 2)
  backWall.receiveShadow = true
  backWall.castShadow = true
  roomGroup.add(backWall)

  // Back baseboard & crown trim
  const backBaseboard = new THREE.Mesh(
    new THREE.BoxGeometry(ROOM_W, 0.12, 0.025),
    trimMat
  )
  backBaseboard.position.set(0, 0.06, -ROOM_D / 2 + 0.012)
  backBaseboard.receiveShadow = true
  roomGroup.add(backBaseboard)

  const backCrown = new THREE.Mesh(
    new THREE.BoxGeometry(ROOM_W + WALL_T, 0.07, WALL_T + 0.04),
    trimMat
  )
  backCrown.position.set(-WALL_T / 2, ROOM_H + 0.035, -ROOM_D / 2 - WALL_T / 2)
  roomGroup.add(backCrown)

  // Left wall (X = -ROOM_W/2) built in 4 segments around real window opening
  const leftX = -ROOM_W / 2 - WALL_T / 2
  const winMinZ = WIN_Z - WIN_W / 2
  const winMaxZ = WIN_Z + WIN_W / 2

  // Bottom segment under window
  const leftBottom = new THREE.Mesh(
    new THREE.BoxGeometry(WALL_T, WIN_Y_MIN, ROOM_D),
    wallMat
  )
  leftBottom.position.set(leftX, WIN_Y_MIN / 2, 0)
  leftBottom.receiveShadow = true
  leftBottom.castShadow = true
  roomGroup.add(leftBottom)

  // Top segment above window
  const topH = ROOM_H - WIN_Y_MAX
  const leftTop = new THREE.Mesh(
    new THREE.BoxGeometry(WALL_T, topH, ROOM_D),
    wallMat
  )
  leftTop.position.set(leftX, WIN_Y_MAX + topH / 2, 0)
  leftTop.receiveShadow = true
  leftTop.castShadow = true
  roomGroup.add(leftTop)

  // Back-left pier (between back wall and window)
  const backPierD = winMinZ - (-ROOM_D / 2)
  const leftBackPier = new THREE.Mesh(
    new THREE.BoxGeometry(WALL_T, WIN_Y_MAX - WIN_Y_MIN, backPierD),
    wallMat
  )
  leftBackPier.position.set(leftX, (WIN_Y_MIN + WIN_Y_MAX) / 2, -ROOM_D / 2 + backPierD / 2)
  leftBackPier.receiveShadow = true
  leftBackPier.castShadow = true
  roomGroup.add(leftBackPier)

  // Front-left pier (between window and front edge)
  const frontPierD = ROOM_D / 2 - winMaxZ
  const leftFrontPier = new THREE.Mesh(
    new THREE.BoxGeometry(WALL_T, WIN_Y_MAX - WIN_Y_MIN, frontPierD),
    wallMat
  )
  leftFrontPier.position.set(leftX, (WIN_Y_MIN + WIN_Y_MAX) / 2, winMaxZ + frontPierD / 2)
  leftFrontPier.receiveShadow = true
  leftFrontPier.castShadow = true
  roomGroup.add(leftFrontPier)

  // Left baseboard & crown
  const leftBaseboard = new THREE.Mesh(
    new THREE.BoxGeometry(0.025, 0.12, ROOM_D),
    trimMat
  )
  leftBaseboard.position.set(-ROOM_W / 2 + 0.012, 0.06, 0)
  leftBaseboard.receiveShadow = true
  roomGroup.add(leftBaseboard)

  const leftCrown = new THREE.Mesh(
    new THREE.BoxGeometry(WALL_T + 0.04, 0.07, ROOM_D),
    trimMat
  )
  leftCrown.position.set(leftX, ROOM_H + 0.035, 0)
  roomGroup.add(leftCrown)

  // Subtle decorative wall strip on open edges (floor cutaway edge)
  const floorEdgeFront = new THREE.Mesh(
    new THREE.BoxGeometry(ROOM_W + WALL_T, 0.16, 0.03),
    wallOuterMat
  )
  floorEdgeFront.position.set(-WALL_T / 2, -0.08, ROOM_D / 2 + 0.015)
  roomGroup.add(floorEdgeFront)

  // Architectural window frame, sill, mullions & glass
  const winCenterY = (WIN_Y_MIN + WIN_Y_MAX) / 2
  const winH = WIN_Y_MAX - WIN_Y_MIN

  // Outer wooden casing
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(WALL_T + 0.06, 0.07, WIN_W + 0.14), woodFrameMat)
  frameTop.position.set(leftX, WIN_Y_MAX + 0.02, WIN_Z)
  roomGroup.add(frameTop)

  const sill = new THREE.Mesh(new THREE.BoxGeometry(WALL_T + 0.18, 0.06, WIN_W + 0.2), trimMat)
  sill.position.set(leftX + 0.05, WIN_Y_MIN, WIN_Z)
  sill.receiveShadow = true
  sill.castShadow = true
  roomGroup.add(sill)

  const frameBack = new THREE.Mesh(new THREE.BoxGeometry(WALL_T + 0.05, winH, 0.07), woodFrameMat)
  frameBack.position.set(leftX, winCenterY, winMinZ - 0.01)
  roomGroup.add(frameBack)

  const frameFront = new THREE.Mesh(new THREE.BoxGeometry(WALL_T + 0.05, winH, 0.07), woodFrameMat)
  frameFront.position.set(leftX, winCenterY, winMaxZ + 0.01)
  roomGroup.add(frameFront)

  // Window mullions (crossbars)
  const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.04, winH, 0.045), trimMat)
  mullionV.position.set(leftX, winCenterY, WIN_Z)
  mullionV.castShadow = true
  roomGroup.add(mullionV)

  const mullionH = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, WIN_W), trimMat)
  mullionH.position.set(leftX, winCenterY + 0.14, WIN_Z)
  mullionH.castShadow = true
  roomGroup.add(mullionH)

  // Curtain rod above window
  const rod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, WIN_W + 0.78, 12),
    new THREE.MeshStandardMaterial({ color: '#6b5344', roughness: 0.4, metalness: 0.4 })
  )
  rod.rotation.x = Math.PI / 2
  rod.position.set(-ROOM_W / 2 + 0.14, WIN_Y_MAX + 0.14, WIN_Z)
  roomGroup.add(rod)

  // Slightly reflective window glass pane
  windowGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#dff2ff',
    transparent: true,
    opacity: 0.14,
    roughness: 0.08,
    metalness: 0.05,
    side: THREE.DoubleSide,
    depthWrite: false
  })
  const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(WIN_W, winH), windowGlassMat)
  glassPane.rotation.y = Math.PI / 2
  glassPane.position.set(leftX - 0.02, winCenterY, WIN_Z)
  roomGroup.add(glassPane)

  // Sky backdrop box directly behind the window
  const skyTex = createSkyTexture(TIME_PRESETS[props.timeOfDay].skyTop, TIME_PRESETS[props.timeOfDay].skyBottom)
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex })
  skyMesh = new THREE.Mesh(new THREE.PlaneGeometry(WIN_W + 0.8, winH + 0.9), skyMat)
  skyMesh.rotation.y = Math.PI / 2
  skyMesh.position.set(leftX - 0.55, winCenterY + 0.06, WIN_Z)
  roomGroup.add(skyMesh)

  // Sun / Moon orb visible through the window
  sunOrbMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.22, 24),
    new THREE.MeshBasicMaterial({ color: '#fff8df' })
  )
  sunOrbMesh.rotation.y = Math.PI / 2
  sunOrbMesh.position.set(leftX - 0.52, TIME_PRESETS[props.timeOfDay].sunOrbY, WIN_Z - 0.45)
  roomGroup.add(sunOrbMesh)

  // Cute stars visible at night
  starsGroup = new THREE.Group()
  const starMat = new THREE.MeshBasicMaterial({ color: '#fff9e6' })
  const starOffsets: [number, number, number][] = [
    [2.05, 0.35, 0.026],
    [1.82, 0.62, 0.018],
    [2.18, -0.05, 0.022],
    [1.68, -0.55, 0.019],
    [2.1, -0.68, 0.025],
    [1.48, 0.25, 0.016]
  ]
  for (const [sy, sz, sr] of starOffsets) {
    const s = new THREE.Mesh(new THREE.CircleGeometry(sr, 6), starMat)
    s.rotation.y = Math.PI / 2
    s.position.set(leftX - 0.5, sy, WIN_Z + sz)
    starsGroup.add(s)
  }
  starsGroup.visible = TIME_PRESETS[props.timeOfDay].showStars
  roomGroup.add(starsGroup)

  // Subtle floor target ring for click-to-move feedback
  const ringGeo = new THREE.RingGeometry(0.16, 0.24, 32)
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#d97b59',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false
  })
  clickRingMesh = new THREE.Mesh(ringGeo, ringMat)
  clickRingMesh.rotation.x = -Math.PI / 2
  clickRingMesh.position.y = 0.02
  roomGroup.add(clickRingMesh)

  targetScene.add(roomGroup)
}

function applyTimeOfDay(presetKey: TimeOfDay) {
  const cfg = TIME_PRESETS[presetKey]
  if (!scene) return

  scene.background = new THREE.Color(cfg.bg)
  scene.environmentIntensity = cfg.envInt

  if (hemiLight) {
    hemiLight.color.set(cfg.hemiSky)
    hemiLight.groundColor.set(cfg.hemiGround)
    hemiLight.intensity = cfg.hemiInt
  }
  if (sunLight) {
    sunLight.color.set(cfg.sunColor)
    sunLight.intensity = cfg.sunInt
    sunLight.position.set(...cfg.sunPos)
  }
  if (fillLight) {
    fillLight.color.set(cfg.fillColor)
    fillLight.intensity = cfg.fillInt
  }
  if (windowBounceLight) {
    windowBounceLight.color.set(cfg.windowGlow)
    windowBounceLight.intensity = cfg.windowGlowInt
  }
  if (skyMesh) {
    const mat = skyMesh.material as THREE.MeshBasicMaterial
    mat.map?.dispose()
    mat.map = createSkyTexture(cfg.skyTop, cfg.skyBottom)
    mat.needsUpdate = true
  }
  if (sunOrbMesh) {
    const mat = sunOrbMesh.material as THREE.MeshBasicMaterial
    mat.color.set(cfg.sunOrbColor)
    sunOrbMesh.position.y = cfg.sunOrbY
  }
  if (starsGroup) {
    starsGroup.visible = cfg.showStars
  }
  if (windowGlassMat) {
    windowGlassMat.color.set(presetKey === 'night' ? '#49619c' : presetKey === 'sunset' ? '#ffd0b0' : '#dff2ff')
  }

  applyLampState()
}

function applyLampState() {
  const autoOn = TIME_PRESETS[props.timeOfDay].lampAutoOn
  const on = props.lampOn || autoOn
  if (tableLampLight) {
    tableLampLight.intensity = on ? 2.4 : 0.0
  }
  if (floorLampLight) {
    floorLampLight.intensity = on ? 2.8 : 0.0
  }
  for (const mat of lampShadeMats) {
    mat.emissive.set('#ffcf87')
    mat.emissiveIntensity = on ? 0.65 : 0.0
  }
}

function rebuildCollisionDebug() {
  if (!scene) return
  if (collisionDebugGroup) {
    scene.remove(collisionDebugGroup)
    collisionDebugGroup.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        ;(o as THREE.Mesh).geometry.dispose()
        ;((o as THREE.Mesh).material as THREE.Material).dispose()
      } else if ((o as THREE.Line).isLine) {
        ;(o as THREE.Line).geometry.dispose()
        ;((o as THREE.Line).material as THREE.Material).dispose()
      }
    })
    collisionDebugGroup = null
  }
  if (!props.showCollisionDebug) return

  collisionDebugGroup = new THREE.Group()
  for (const box of collisionBoxes) {
    const w = box.maxX - box.minX
    const d = box.maxZ - box.minZ
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.35, d),
      new THREE.MeshBasicMaterial({ color: '#ff5252', wireframe: true, transparent: true, opacity: 0.7 })
    )
    mesh.position.set((box.minX + box.maxX) / 2, 0.175, (box.minZ + box.maxZ) / 2)
    collisionDebugGroup.add(mesh)
  }

  // Also visualize registered interaction anchors, approach points, and facing directions
  const kindColors: Record<string, string> = {
    sit: '#2196f3',
    lie: '#9c27b0',
    look: '#ff9800',
    emote: '#4caf50'
  }
  for (const anchor of interactionRegistry.getAllAnchors()) {
    const resolved = interactionRegistry.resolveAnchor(anchor)
    const color = kindColors[anchor.spec.kind] ?? '#00bcd4'

    const marker = new THREE.Mesh(
      new THREE.RingGeometry(0.11, 0.16, 20),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    )
    marker.rotation.x = -Math.PI / 2
    marker.position.set(resolved.worldPos.x, Math.max(resolved.worldPos.y, 0.03), resolved.worldPos.z)
    collisionDebugGroup.add(marker)

    const approachDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#2ecc71' })
    )
    approachDot.position.set(resolved.approachPos.x, 0.08, resolved.approachPos.z)
    collisionDebugGroup.add(approachDot)

    // Facing indicator line
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(resolved.worldPos.x, Math.max(resolved.worldPos.y, 0.04) + 0.02, resolved.worldPos.z),
      new THREE.Vector3(
        resolved.worldPos.x + Math.sin(resolved.worldYaw) * 0.36,
        Math.max(resolved.worldPos.y, 0.04) + 0.02,
        resolved.worldPos.z + Math.cos(resolved.worldYaw) * 0.36
      )
    ])
    const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color }))
    collisionDebugGroup.add(line)
  }

  scene.add(collisionDebugGroup)
}

function emitInteractablesSnapshot() {
  const occupiedKey = interactionController?.getOccupiedKey() ?? null
  const approachingKey = interactionController?.getApproachingKey() ?? null
  const summaries = interactionRegistry.getSummaries(occupiedKey, approachingKey)
  emit('interactables-change', summaries)
  const active = summaries.find(s => s.isOccupied || s.isApproaching) ?? null
  activeInteractionSummary = active
  emit('active-interaction-change', active)
}

function handleControllerAnimation(req: InteractionAnimationRequest) {
  playAnimation(req.clip, {
    loop: req.loop ? THREE.LoopRepeat : THREE.LoopOnce,
    clampWhenFinished: req.clampWhenFinished ?? false,
    fade: req.fade ?? 0.22
  })
}

function handleControllerPhaseChange(phase: InteractionPhase, anchor: RegisteredAnchor | null) {
  if (phase === 'free') {
    if (currentMode === 'interact') currentMode = 'locomotion'
  } else if (phase === 'approaching') {
    currentMode = 'locomotion'
  } else if (anchor) {
    currentMode = 'interact'
  }
  emitInteractablesSnapshot()
}

function playAnimation(name: string, options: { loop?: THREE.AnimationActionLoopStyles, fade?: number, clampWhenFinished?: boolean } = {}) {
  if (!mixer || !clipMap.has(name)) return
  if (activeClipName === name && options.loop !== THREE.LoopOnce) return

  const clip = clipMap.get(name)!
  const nextAction = mixer.clipAction(clip)
  nextAction.reset()
  nextAction.setLoop(options.loop ?? THREE.LoopRepeat, options.loop === THREE.LoopOnce ? 1 : Infinity)
  nextAction.clampWhenFinished = options.clampWhenFinished ?? false

  const fade = options.fade ?? 0.22
  if (activeAction && activeAction !== nextAction) {
    nextAction.enabled = true
    nextAction.setEffectiveWeight(1)
    activeAction.crossFadeTo(nextAction, fade, false)
  }
  nextAction.play()
  activeAction = nextAction
  activeClipName = name
  currentActionLabel.value = name
  emit('state-change', name)
}

function triggerBlinkOverlay() {
  const isSleeping = currentMode === 'sleep' || interactionController?.getActiveAnchor()?.spec.kind === 'lie'
  if (!overlayMixer || !clipMap.has('Blink') || isSleeping) return
  const blinkClip = clipMap.get('Blink')!
  const action = overlayMixer.clipAction(blinkClip)
  action.reset()
  action.setLoop(THREE.LoopOnce, 1)
  action.clampWhenFinished = false
  action.fadeIn(0.06)
  action.play()
}

function triggerEmote(name: string) {
  if (!clipMap.has(name)) return
  moveTarget = null
  if (interactionController?.isBusy()) {
    if (interactionController.isMounted()) {
      interactionController.exitInteraction(musePos, museYaw)
      return
    }
    interactionController.cancelApproach()
  }
  if (name === 'Sleep') {
    currentMode = 'sleep'
    playAnimation('Sleep', { fade: 0.35 })
    return
  }
  if (name === 'Sit_Idle' || name === 'Sit_Down') {
    currentMode = 'sit'
    if (clipMap.has('Sit_Down')) {
      playAnimation('Sit_Down', { loop: THREE.LoopOnce, clampWhenFinished: true, fade: 0.25 })
      sitTransitionTimer = (clipMap.get('Sit_Down')?.duration ?? 0.8) - 0.05
    } else {
      playAnimation('Sit_Idle', { fade: 0.25 })
    }
    return
  }
  currentMode = 'emote'
  playAnimation(name, { loop: THREE.LoopOnce, fade: 0.2, clampWhenFinished: false })
  emoteTimer = Math.max((clipMap.get(name)?.duration ?? 1.2) - 0.15, 0.5)
}

function wakeUpOrStand() {
  if (interactionController?.isBusy()) {
    interactionController.exitInteraction(musePos, museYaw)
    return
  }
  if (currentMode === 'sit' && clipMap.has('Stand_Up')) {
    currentMode = 'emote'
    playAnimation('Stand_Up', { loop: THREE.LoopOnce, fade: 0.2 })
    emoteTimer = Math.max((clipMap.get('Stand_Up')?.duration ?? 0.8) - 0.1, 0.4)
  } else {
    currentMode = 'locomotion'
    playAnimation('Idle', { fade: 0.28 })
  }
}

function triggerInteractable(key: string) {
  if (!interactionController) return
  const anchor = interactionRegistry.getAnchor(key)
  if (!anchor) return
  moveTarget = null
  interactionController.requestInteraction(anchor, musePos, museYaw)
}

function triggerJump() {
  if (jumpCooldown > 0 || !museRoot) return
  if (interactionController?.isMounted()) {
    interactionController.exitInteraction(musePos, museYaw)
    return
  }
  if (interactionController?.getPhase() === 'approaching') {
    interactionController.cancelApproach()
  }
  if (currentMode === 'sleep' || currentMode === 'sit') {
    wakeUpOrStand()
    return
  }
  jumpCooldown = 0.72
  jumpVelocityY = 3.2
  if (clipMap.has('Jump')) {
    currentMode = 'emote'
    playAnimation('Jump', { loop: THREE.LoopOnce, fade: 0.12 })
    emoteTimer = Math.min(clipMap.get('Jump')?.duration ?? 0.65, 0.72)
  }
}

function resetMusePosition() {
  interactionController?.reset()
  musePos.set(0.0, 0, 0.55)
  museYaw = 0.25
  moveTarget = null
  currentMode = 'locomotion'
  jumpHeightY = 0
  jumpVelocityY = 0
  playAnimation('Idle', { fade: 0.2 })
  if (musePosePivot) {
    musePosePivot.rotation.set(0, 0, 0)
  }
  if (museRoot) {
    museRoot.position.copy(musePos)
    museRoot.rotation.y = museYaw
  }
  emitInteractablesSnapshot()
}

function resetCamera() {
  if (!camera || !controls) return
  camera.position.set(4.55, 3.85, 5.15)
  controls.target.set(-0.2, 0.75, -0.25)
  controls.update()
}

function setVirtualKey(dir: 'up' | 'down' | 'left' | 'right', pressed: boolean) {
  keys[dir] = pressed
  if (pressed) {
    moveTarget = null
  }
}

function checkNearbySpot(): NearbySpot | null {
  // While occupying an anchor, show its exit prompt directly
  const activeAnchor = interactionController?.getActiveAnchor()
  const phase = interactionController?.getPhase()
  if (activeAnchor && (phase === 'occupying' || phase === 'entering')) {
    if (activeAnchor.spec.kind === 'sit' || activeAnchor.spec.kind === 'lie') {
      return {
        id: activeAnchor.key,
        label: activeAnchor.spec.exitLabel ?? (activeAnchor.spec.kind === 'lie' ? '起床' : '站起來'),
        icon: activeAnchor.spec.icon,
        action: activeAnchor.key,
        isOccupied: true
      }
    }
    return null
  }

  const nearest = interactionRegistry.findNearestAnchor(musePos)
  if (!nearest) return null
  return {
    id: nearest.key,
    label: nearest.spec.label,
    icon: nearest.spec.icon,
    action: nearest.key,
    isOccupied: false
  }
}

function triggerNearbySpot() {
  const spot = nearbySpot.value
  if (!spot || !interactionController) return
  if (spot.isOccupied) {
    interactionController.exitInteraction(musePos, museYaw)
    return
  }
  const anchor = interactionRegistry.getAnchor(spot.action)
  if (anchor) {
    moveTarget = null
    interactionController.requestInteraction(anchor, musePos, museYaw)
  }
}

function resolveCollisions(x: number, z: number): { x: number, z: number } {
  let rx = THREE.MathUtils.clamp(x, -ROOM_W / 2 + MUSE_RADIUS + 0.08, ROOM_W / 2 - MUSE_RADIUS - 0.08)
  let rz = THREE.MathUtils.clamp(z, -ROOM_D / 2 + MUSE_RADIUS + 0.08, ROOM_D / 2 - MUSE_RADIUS - 0.08)

  for (const box of collisionBoxes) {
    const minX = box.minX - MUSE_RADIUS
    const maxX = box.maxX + MUSE_RADIUS
    const minZ = box.minZ - MUSE_RADIUS
    const maxZ = box.maxZ + MUSE_RADIUS
    if (rx > minX && rx < maxX && rz > minZ && rz < maxZ) {
      const pushLeft = rx - minX
      const pushRight = maxX - rx
      const pushBack = rz - minZ
      const pushFront = maxZ - rz
      const smallest = Math.min(pushLeft, pushRight, pushBack, pushFront)
      if (smallest === pushLeft) rx = minX
      else if (smallest === pushRight) rx = maxX
      else if (smallest === pushBack) rz = minZ
      else rz = maxZ
    }
  }
  return { x: rx, z: rz }
}

function onKeyDown(e: KeyboardEvent) {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      keys.up = true
      moveTarget = null
      break
    case 'KeyS':
    case 'ArrowDown':
      keys.down = true
      moveTarget = null
      break
    case 'KeyA':
    case 'ArrowLeft':
      keys.left = true
      moveTarget = null
      break
    case 'KeyD':
    case 'ArrowRight':
      keys.right = true
      moveTarget = null
      break
    case 'ShiftLeft':
    case 'ShiftRight':
      keys.shift = true
      break
    case 'Space':
      e.preventDefault()
      triggerJump()
      break
    case 'KeyE':
      if (nearbySpot.value) triggerNearbySpot()
      break
  }
}

function onKeyUp(e: KeyboardEvent) {
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      keys.up = false
      break
    case 'KeyS':
    case 'ArrowDown':
      keys.down = false
      break
    case 'KeyA':
    case 'ArrowLeft':
      keys.left = false
      break
    case 'KeyD':
    case 'ArrowRight':
      keys.right = false
      break
    case 'ShiftLeft':
    case 'ShiftRight':
      keys.shift = false
      break
  }
}

function onPointerDown(e: PointerEvent) {
  pointerDownPos = { x: e.clientX, y: e.clientY }
}

function onPointerMove(e: PointerEvent) {
  if (!renderer || !camera || isLoading.value) return
  const now = performance.now()
  if (now - lastHoverCheck < 60) return
  lastHoverCheck = now

  const clickables = interactionRegistry.getClickableObjects()
  if (clickables.length === 0) return

  const rect = renderer.domElement.getBoundingClientRect()
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
  raycaster.setFromCamera(pointer, camera)
  const hits = raycaster.intersectObjects(clickables, true)
  renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : ''
}

function onPointerUp(e: PointerEvent) {
  if (e.button !== 0 || !renderer || !camera || !floorMesh) return
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y)
  if (dist > 6) return // Dragged camera, not a click

  const rect = renderer.domElement.getBoundingClientRect()
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1

  raycaster.setFromCamera(pointer, camera)

  // First check if user clicked directly on a registered interactable object
  const clickables = interactionRegistry.getClickableObjects()
  if (clickables.length > 0 && interactionController) {
    const objHits = raycaster.intersectObjects(clickables, true)
    if (objHits.length > 0 && objHits[0]) {
      const anchor = interactionRegistry.findAnchorForHit(objHits[0].object, objHits[0].point)
      if (anchor) {
        moveTarget = null
        interactionController.requestInteraction(anchor, musePos, museYaw)
        return
      }
    }
  }

  const hits = raycaster.intersectObject(floorMesh, false)
  if (hits.length > 0 && hits[0]) {
    const p = hits[0].point
    const safe = resolveCollisions(p.x, p.z)
    moveTarget = new THREE.Vector3(safe.x, 0, safe.z)

    if (interactionController?.isMounted()) {
      interactionController.exitInteraction(musePos, museYaw)
    } else {
      interactionController?.cancelApproach()
      if (currentMode === 'sleep' || currentMode === 'sit') {
        wakeUpOrStand()
      } else if (currentMode === 'emote') {
        currentMode = 'locomotion'
      }
    }

    if (clickRingMesh) {
      clickRingMesh.position.set(safe.x, 0.025, safe.z)
      clickRingMesh.scale.setScalar(0.5)
      ;(clickRingMesh.material as THREE.MeshBasicMaterial).opacity = 0.85
      clickRingTimer = 0.7
    }
  }
}

function initScene() {
  const mount = mountRef.value
  if (!mount) return

  const width = Math.max(mount.clientWidth, 1)
  const height = Math.max(mount.clientHeight, 1)

  scene = new THREE.Scene()
  scene.background = new THREE.Color(TIME_PRESETS[props.timeOfDay].bg)

  camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 80)
  camera.position.set(4.55, 3.85, 5.15)

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance'
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(width, height)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.02
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  mount.innerHTML = ''
  mount.appendChild(renderer.domElement)

  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  renderer.domElement.addEventListener('pointermove', onPointerMove)
  renderer.domElement.addEventListener('pointerup', onPointerUp)

  pmremGenerator = new THREE.PMREMGenerator(renderer)
  envRenderTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04)
  scene.environment = envRenderTarget.texture
  scene.environmentIntensity = TIME_PRESETS[props.timeOfDay].envInt

  // Lights
  hemiLight = new THREE.HemisphereLight('#fffdf9', '#d8c7b2', 1.1)
  scene.add(hemiLight)

  sunLight = new THREE.DirectionalLight('#fff5e2', 2.4)
  sunLight.position.set(-8.0, 7.6, 2.2)
  sunLight.castShadow = true
  sunLight.shadow.mapSize.set(2048, 2048)
  sunLight.shadow.camera.near = 1
  sunLight.shadow.camera.far = 22
  sunLight.shadow.camera.left = -5.5
  sunLight.shadow.camera.right = 5.5
  sunLight.shadow.camera.top = 5.5
  sunLight.shadow.camera.bottom = -5.5
  sunLight.shadow.bias = -0.0005
  sunLight.shadow.normalBias = 0.02
  scene.add(sunLight)

  fillLight = new THREE.DirectionalLight('#d9ebff', 0.7)
  fillLight.position.set(5.5, 4.2, 6.0)
  scene.add(fillLight)

  // Window soft daylight bounce
  windowBounceLight = new THREE.PointLight('#eef7ff', 1.2, 7.5, 1.8)
  windowBounceLight.position.set(-2.3, 1.65, WIN_Z)
  scene.add(windowBounceLight)

  // Warm bedside table lamp light
  tableLampLight = new THREE.PointLight('#ffcb80', 0, 4.5, 2.0)
  tableLampLight.position.set(0.36, 1.05, -2.18)
  scene.add(tableLampLight)

  // Warm arc floor lamp light
  floorLampLight = new THREE.PointLight('#ffcf8c', 0, 6.0, 1.8)
  floorLampLight.position.set(2.35, 1.48, -1.95)
  scene.add(floorLampLight)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.target.set(-0.2, 0.75, -0.25)
  controls.minDistance = 2.0
  controls.maxDistance = 12.5
  controls.maxPolarAngle = Math.PI * 0.48
  controls.minPolarAngle = 0.22
  controls.update()

  buildRoomArchitecture(scene)
  applyTimeOfDay(props.timeOfDay)
}

async function loadRoomAndMuse() {
  if (!scene) return
  const runId = ++loadRunId
  isLoading.value = true
  loadProgress.value = 0
  errorMessage.value = null
  collisionBoxes = []
  lampShadeMats = []
  interactionRegistry.clear()
  interactionController?.reset()

  const loader = new GLTFLoader()
  const totalSteps = ROOM_FURNITURE.length + 1
  let completed = 0

  const bumpProgress = (label: string) => {
    completed++
    loadingLabel.value = label
    loadProgress.value = Math.min(100, (completed / totalSteps) * 100)
  }

  try {
    // Load all Polyfork furniture assets in parallel
    await Promise.all(
      ROOM_FURNITURE.map(async (item) => {
        const gltf = await loader.loadAsync(item.file)
        if (isDisposed || runId !== loadRunId || !scene) return

        const wrapper = new THREE.Group()
        wrapper.name = item.id
        const obj = gltf.scene

        obj.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh
            mesh.castShadow = item.castShadow ?? true
            mesh.receiveShadow = item.receiveShadow ?? true

            if (item.emissiveWarm && mesh.material) {
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
              mats.forEach((m) => {
                if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                  const std = (m as THREE.MeshStandardMaterial).clone()
                  mesh.material = std
                  // Collect light-colored shade meshes to glow when lamp is on
                  const c = std.color
                  const luma = c ? (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) : 0
                  if (luma > 0.45) {
                    lampShadeMats.push(std)
                  }
                }
              })
            }
          }
        })

        wrapper.add(obj)
        wrapper.scale.setScalar(item.scale ?? 1)
        wrapper.rotation.y = item.rotationY ?? 0
        wrapper.position.set(item.x, item.y ?? 0, item.z)
        wrapper.updateMatrixWorld(true)

        if (item.alignToFloor) {
          const box = new THREE.Box3().setFromObject(wrapper)
          wrapper.position.y += (item.y ?? 0) - box.min.y
          wrapper.updateMatrixWorld(true)
        }

        scene.add(wrapper)

        // Register interaction anchors from inline spec, room preset, or embedded GLB userData
        const specs = item.interactions ?? ROOM_INTERACTION_SPECS[item.id]
        if (specs && specs.length > 0) {
          interactionRegistry.register(wrapper, specs, item.id)
        }
        interactionRegistry.registerFromUserData(obj)

        if (item.collide) {
          const box = new THREE.Box3().setFromObject(wrapper)
          const pad = item.collidePadding ?? 0
          collisionBoxes.push({
            minX: box.min.x - pad,
            maxX: box.max.x + pad,
            minZ: box.min.z - pad,
            maxZ: box.max.z + pad,
            name: item.collideName ?? item.id
          })
        }

        bumpProgress(`擺放家具 (${completed + 1}/${totalSteps})`)
      })
    )

    if (isDisposed || runId !== loadRunId || !scene) return

    applyLampState()
    rebuildCollisionDebug()

    // Load Muse (Cream_Plush_v2.glb)
    loadingLabel.value = '迎接 Muse 進入房間...'
    const museGltf = await loader.loadAsync('/models/Cream_Plush_v2.glb')
    if (isDisposed || runId !== loadRunId || !scene) return

    const museScene = museGltf.scene
    museScene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.frustumCulled = false
      }
    })

    const rawBox = new THREE.Box3().setFromObject(museScene)
    const rawCenter = new THREE.Vector3()
    rawBox.getCenter(rawCenter)

    const wrapper = new THREE.Group()
    wrapper.name = 'muse-character'

    // Separate pose pivot lets lying/tilting rotate cleanly without fighting AnimationMixer tracks
    const posePivot = new THREE.Group()
    posePivot.name = 'muse-pose-pivot'
    museScene.scale.setScalar(MUSE_SCALE)
    museScene.position.set(-rawCenter.x * MUSE_SCALE, -rawBox.min.y * MUSE_SCALE, -rawCenter.z * MUSE_SCALE)
    posePivot.add(museScene)
    wrapper.add(posePivot)

    wrapper.position.copy(musePos)
    wrapper.rotation.y = museYaw
    scene.add(wrapper)
    museRoot = wrapper
    musePosePivot = posePivot

    // Setup animation mixers on museScene so root/posePivot remain free for interaction controller
    mixer = new THREE.AnimationMixer(museScene)
    overlayMixer = new THREE.AnimationMixer(museScene)
    clipMap.clear()
    for (const clip of museGltf.animations) {
      clipMap.set(clip.name, clip)
    }

    // Initialize decoupled interaction controller
    interactionController = new InteractionController(interactionRegistry, MUSE_POSE_PROFILE, {
      resolveSafeFloor: resolveCollisions,
      playAnimation: handleControllerAnimation,
      onPhaseChange: handleControllerPhaseChange,
      getClipDuration: name => clipMap.get(name)?.duration
    })

    emit('clips-ready', Array.from(clipMap.keys()))
    emitInteractablesSnapshot()
    playAnimation('Idle', { fade: 0.0 })

    bumpProgress('完成！')
    isLoading.value = false
    emit('ready')
  } catch (err) {
    if (isDisposed || runId !== loadRunId) return
    console.error('[MuseRoomScene] Failed to load assets:', err)
    errorMessage.value = err instanceof Error ? err.message : '無法載入 3D 房間素材。'
    isLoading.value = false
  }
}

function reloadScene() {
  if (!scene) return
  loadRoomAndMuse()
}

function updateCharacter(dt: number) {
  if (!museRoot || !camera) return

  // Handle emote / sit transition timers
  if (currentMode === 'sit' && sitTransitionTimer > 0) {
    sitTransitionTimer -= dt
    if (sitTransitionTimer <= 0 && clipMap.has('Sit_Idle')) {
      playAnimation('Sit_Idle', { fade: 0.15 })
    }
  } else if (currentMode === 'emote' && emoteTimer > 0) {
    emoteTimer -= dt
    if (emoteTimer <= 0 && jumpHeightY <= 0.001) {
      currentMode = 'locomotion'
    }
  }

  // Handle jump arc
  if (jumpCooldown > 0) jumpCooldown = Math.max(0, jumpCooldown - dt)
  if (jumpHeightY > 0 || jumpVelocityY > 0) {
    jumpHeightY += jumpVelocityY * dt
    jumpVelocityY -= 11.5 * dt
    if (jumpHeightY <= 0) {
      jumpHeightY = 0
      jumpVelocityY = 0
    }
  }

  // Keyboard directional input relative to camera horizontal direction
  let inputX = 0
  let inputZ = 0
  if (keys.up) inputZ += 1
  if (keys.down) inputZ -= 1
  if (keys.left) inputX -= 1
  if (keys.right) inputX += 1

  if (inputX !== 0 || inputZ !== 0) {
    if (interactionController?.isMounted()) {
      interactionController.exitInteraction(musePos, museYaw)
    } else if (interactionController?.getPhase() === 'approaching') {
      interactionController.cancelApproach()
    } else if (currentMode === 'sleep' || currentMode === 'sit') {
      wakeUpOrStand()
    } else if (currentMode === 'emote' && jumpHeightY <= 0.001) {
      currentMode = 'locomotion'
    }
  }

  // Advance decoupled interaction controller
  const stepOut = interactionController?.update(dt, musePos, museYaw)
  if (stepOut?.controlsTransform) {
    musePos.copy(stepOut.pos)
    museYaw = stepOut.yaw
    museRoot.position.copy(musePos)
    museRoot.rotation.y = museYaw
    if (musePosePivot) {
      musePosePivot.rotation.set(stepOut.posePitch, 0, stepOut.poseRoll)
    }
  } else {
    let isMoving = false
    let running = keys.shift

    const activeWalkTarget = stepOut?.phase === 'approaching' && stepOut.approachTarget
      ? stepOut.approachTarget
      : moveTarget

    if (inputX !== 0 || inputZ !== 0) {
      camera.getWorldDirection(cameraForward)
      cameraForward.y = 0
      if (cameraForward.lengthSq() < 0.0001) cameraForward.set(0, 0, -1)
      cameraForward.normalize()
      cameraRight.crossVectors(cameraForward, THREE.Object3D.DEFAULT_UP).normalize()

      moveDir.set(0, 0, 0)
      moveDir.addScaledVector(cameraForward, inputZ)
      moveDir.addScaledVector(cameraRight, inputX)
      moveDir.normalize()

      const speed = props.moveSpeed * (running ? 1.65 : 1.0)
      const next = resolveCollisions(musePos.x + moveDir.x * speed * dt, musePos.z + moveDir.z * speed * dt)
      musePos.x = next.x
      musePos.z = next.z

      const targetYaw = Math.atan2(moveDir.x, moveDir.z)
      museYaw = lerpAngle(museYaw, targetYaw, Math.min(1, dt * 11))
      isMoving = true
    } else if (activeWalkTarget) {
      const dx = activeWalkTarget.x - musePos.x
      const dz = activeWalkTarget.z - musePos.z
      const dist = Math.hypot(dx, dz)
      if (dist < 0.08) {
        if (activeWalkTarget === moveTarget) moveTarget = null
      } else {
        running = dist > 2.2
        const speed = props.moveSpeed * (running ? 1.38 : 1.0)
        const nx = dx / dist
        const nz = dz / dist
        const step = Math.min(speed * dt, dist)
        const next = resolveCollisions(musePos.x + nx * step, musePos.z + nz * step)
        // Stop if blocked by obstacle
        if (Math.hypot(next.x - musePos.x, next.z - musePos.z) < step * 0.15) {
          if (activeWalkTarget === moveTarget) {
            moveTarget = null
          } else {
            interactionController?.cancelApproach()
          }
        } else {
          musePos.x = next.x
          musePos.z = next.z
          const targetYaw = Math.atan2(nx, nz)
          museYaw = lerpAngle(museYaw, targetYaw, Math.min(1, dt * 11))
          isMoving = true
        }
      }
    }

    // Update locomotion animation
    if (currentMode === 'locomotion' && jumpHeightY <= 0.001) {
      if (isMoving) {
        if (running && clipMap.has('Run')) {
          playAnimation('Run', { fade: 0.16 })
        } else if (clipMap.has('Walk')) {
          playAnimation('Walk', { fade: 0.16 })
        }
      } else if (clipMap.has('Idle')) {
        playAnimation('Idle', { fade: 0.22 })
      }
    }

    // Apply transform
    museRoot.position.set(musePos.x, jumpHeightY, musePos.z)
    museRoot.rotation.y = museYaw
    if (musePosePivot) {
      musePosePivot.rotation.set(stepOut?.posePitch ?? 0, 0, stepOut?.poseRoll ?? 0)
    }
  }

  // Subtle random blinking overlay
  blinkCooldown -= dt
  if (blinkCooldown <= 0) {
    triggerBlinkOverlay()
    blinkCooldown = 2.8 + Math.random() * 3.8
  }

  // Click ring pulse fade
  if (clickRingMesh && clickRingTimer > 0) {
    clickRingTimer = Math.max(0, clickRingTimer - dt)
    const p = 1 - clickRingTimer / 0.7
    clickRingMesh.scale.setScalar(0.55 + p * 1.15)
    ;(clickRingMesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85
  }

  // Emit position & proximity spot periodically
  const now = performance.now()
  if (now - lastPosEmit > 140) {
    lastPosEmit = now
    emit('position-change', { x: musePos.x, z: musePos.z })
    const spot = checkNearbySpot()
    if (spot?.id !== nearbySpot.value?.id || spot?.label !== nearbySpot.value?.label) {
      nearbySpot.value = spot
      emit('nearby-change', spot)
    }
  }

  // Follow camera mode
  if (props.cameraMode === 'follow' && controls) {
    followTargetVec.set(musePos.x, 0.7, musePos.z)
    controls.target.lerp(followTargetVec, Math.min(1, dt * 5.0))
    const desiredCamPos = followTargetVec.clone().add(desiredFollowOffset)
    camera.position.lerp(desiredCamPos, Math.min(1, dt * 2.8))
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI
  return a + diff * t
}

function animate(now: number) {
  if (isDisposed) return
  rafId = requestAnimationFrame(animate)

  const dt = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.05) : 0.016
  lastFrameTime = now

  updateCharacter(dt)
  mixer?.update(dt)
  overlayMixer?.update(dt)
  controls?.update()

  if (renderer && scene && camera) {
    renderer.render(scene, camera)
  }

  fpsFrameCount++
  if (now - fpsLastUpdate > 500) {
    fps.value = Math.round((fpsFrameCount * 1000) / (now - fpsLastUpdate))
    fpsFrameCount = 0
    fpsLastUpdate = now
  }
}

watch(() => props.timeOfDay, (val) => {
  applyTimeOfDay(val)
})

watch(() => props.lampOn, () => {
  applyLampState()
})

watch(() => props.showCollisionDebug, () => {
  rebuildCollisionDebug()
})

onMounted(() => {
  initScene()
  loadRoomAndMuse()

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)

  if (mountRef.value) {
    resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry || !renderer || !camera) return
      const w = Math.max(entry.contentRect.width, 1)
      const h = Math.max(entry.contentRect.height, 1)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    })
    resizeObserver.observe(mountRef.value)
  }

  lastFrameTime = performance.now()
  fpsLastUpdate = lastFrameTime
  rafId = requestAnimationFrame(animate)
})

onBeforeUnmount(() => {
  isDisposed = true
  cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)

  if (renderer?.domElement) {
    renderer.domElement.removeEventListener('pointerdown', onPointerDown)
    renderer.domElement.removeEventListener('pointermove', onPointerMove)
    renderer.domElement.removeEventListener('pointerup', onPointerUp)
  }

  controls?.dispose()
  mixer?.stopAllAction()
  overlayMixer?.stopAllAction()
  envRenderTarget?.dispose()
  pmremGenerator?.dispose()

  scene?.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh
      mesh.geometry?.dispose()
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      mats.forEach((m) => m?.dispose())
    }
  })

  renderer?.dispose()
})

defineExpose({
  triggerEmote,
  wakeUpOrStand,
  triggerJump,
  resetMusePosition,
  resetCamera,
  triggerNearbySpot,
  triggerInteractable,
  getInteractables: () => interactionRegistry.getSummaries(
    interactionController?.getOccupiedKey() ?? null,
    interactionController?.getApproachingKey() ?? null
  ),
  getActiveInteraction: () => activeInteractionSummary
})
</script>

<style scoped>
.room-stage {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  user-select: none;
  touch-action: none;
}

.room-canvas-mount {
  width: 100%;
  height: 100%;
  cursor: grab;
}

.room-canvas-mount:active {
  cursor: grabbing;
}

.room-overlay {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(246, 243, 238, 0.86);
  backdrop-filter: blur(10px);
}

.loading-card,
.error-card {
  width: min(320px, 90%);
  padding: 26px 24px;
  border-radius: 18px;
  background: #fffdf9;
  border: 1px solid var(--border);
  box-shadow: var(--shadow-lg);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.spinner {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 3px solid var(--accent-soft);
  border-top-color: var(--accent);
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.loading-title,
.error-title {
  font-size: 1rem;
  font-weight: 700;
  color: var(--text);
}

.loading-sub,
.error-detail {
  font-size: 0.82rem;
  color: var(--text-muted);
}

.progress-track {
  width: 100%;
  height: 6px;
  border-radius: 999px;
  background: var(--bg-subtle);
  overflow: hidden;
  margin-top: 4px;
}

.progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #f0b494 0%, var(--accent) 100%);
  transition: width 0.2s ease;
}

.progress-text {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text-soft);
  font-variant-numeric: tabular-nums;
}

.retry-btn {
  margin-top: 6px;
  padding: 8px 18px;
  border-radius: 999px;
  border: none;
  background: var(--accent);
  color: #fff;
  font-weight: 600;
  font-size: 0.88rem;
  cursor: pointer;
}

.hud {
  position: absolute;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}

.hud-top-left {
  top: 14px;
  left: 14px;
}

.hud-bottom-left {
  bottom: 14px;
  left: 14px;
  max-width: calc(100% - 28px);
}

.hud-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(255, 253, 249, 0.88);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(42, 36, 32, 0.1);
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
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--success);
}

.hud-dot.state-Walk,
.hud-dot.state-Run {
  background: var(--accent);
}

.hud-dot.state-Sleep {
  background: #6c7bc9;
}

.hud-hint {
  display: inline-block;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(255, 253, 249, 0.82);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(42, 36, 32, 0.08);
  font-size: 0.74rem;
  color: var(--text-muted);
}

.interact-pill {
  position: absolute;
  bottom: 58px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 12;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-radius: 999px;
  border: 1px solid rgba(217, 123, 89, 0.45);
  background: rgba(255, 253, 249, 0.94);
  backdrop-filter: blur(10px);
  color: var(--text);
  font-size: 0.86rem;
  font-weight: 600;
  box-shadow: 0 8px 22px rgba(42, 36, 32, 0.14);
  cursor: pointer;
  transition: transform 0.15s ease, background-color 0.15s ease;
}

.interact-pill:hover {
  transform: translateX(-50%) translateY(-2px);
  background: #fff;
}

.interact-pill.is-occupied {
  border-color: rgba(108, 123, 201, 0.55);
  background: rgba(244, 246, 255, 0.96);
}

.interact-pill.is-occupied .interact-key {
  background: #6c7bc9;
}

.interact-key {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--accent);
  color: #fff;
  font-size: 0.76rem;
  font-weight: 700;
}

.touch-pad {
  display: none;
  position: absolute;
  right: 16px;
  bottom: 52px;
  z-index: 12;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.pad-mid {
  display: flex;
  gap: 6px;
}

.pad-btn {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  border: 1px solid rgba(42, 36, 32, 0.14);
  background: rgba(255, 253, 249, 0.84);
  backdrop-filter: blur(8px);
  color: var(--text);
  font-size: 0.95rem;
  font-weight: 700;
  cursor: pointer;
  box-shadow: var(--shadow-sm);
}

.pad-btn:active {
  background: var(--accent-soft);
  color: var(--accent-hover);
}

.pad-jump {
  background: rgba(217, 123, 89, 0.16);
  color: var(--accent-hover);
}

@media (max-width: 768px) {
  .touch-pad {
    display: flex;
  }

  .hud-bottom-left {
    display: none;
  }
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.25s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.pop-enter-active,
.pop-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(8px);
}
</style>
