<template>
  <div class="muse-workspace">
    <!-- Left / Main 3D Stage -->
    <section class="stage-pane" aria-label="3D 模型預覽視窗">
      <ClientOnly>
        <MuseViewer
          ref="viewerRef"
          :model-url="currentModelUrl"
          :model-name="currentModelName"
          :background-preset="backgroundPreset"
          :lighting-preset="lightingPreset"
          :show-grid="showGrid"
          :show-skeleton="showSkeleton"
          :wireframe="wireframe"
          :auto-rotate="autoRotate"
          :speed="speed"
          :crossfade="crossfade"
          :loop-mode="loopMode"
          @clips-loaded="onClipsLoaded"
          @stats-loaded="onStatsLoaded"
          @playback-update="onPlaybackUpdate"
          @clip-changed="onClipChanged"
          @file-dropped="loadLocalFile"
        />
        <template #fallback>
          <div class="viewer-fallback">
            <p>正在初始化 Three.js 攝影棚...</p>
          </div>
        </template>
      </ClientOnly>
    </section>

    <!-- Right Control Panel -->
    <aside class="inspector-pane" aria-label="動作模組與環境控制面板">
      <div class="inspector-header">
        <div>
          <span class="panel-eyebrow">Muse Studio</span>
          <h1>動作模組測試台</h1>
        </div>
        <button
          v-if="hasClip('Blink')"
          type="button"
          class="blink-btn"
          title="在目前動作上疊加一次眨眼"
          @click="viewerRef?.triggerBlink()"
        >
          眨眼
        </button>
      </div>

      <!-- Playback Controls -->
      <section class="panel-section">
        <div class="section-label-row">
          <h2>播放控制</h2>
          <span class="active-clip-tag">{{ activeClipLabel }}</span>
        </div>

        <div class="transport-row">
          <button type="button" class="transport-btn transport-primary" @click="onTogglePlay">
            <svg v-if="playback.isPlaying" width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
              <rect x="6" y="4" width="4" height="16" rx="1" />
              <rect x="14" y="4" width="4" height="16" rx="1" />
            </svg>
            <svg v-else width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
              <polygon points="6 4 20 12 6 20 6 4" />
            </svg>
            {{ playback.isPlaying ? '暫停' : '播放' }}
          </button>
          <button type="button" class="transport-btn" @click="viewerRef?.stopAnimation()">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <rect x="5" y="5" width="14" height="14" rx="2" />
            </svg>
            停止
          </button>
        </div>

        <!-- Scrubber -->
        <div class="scrubber-wrap">
          <input
            type="range"
            class="range-input"
            min="0"
            :max="playback.duration || 1"
            step="0.01"
            :value="playback.currentTime"
            :disabled="!playback.clipName"
            aria-label="動畫時間軸"
            @input="onSeek"
          >
          <div class="time-row">
            <span>{{ playback.currentTime.toFixed(2) }}s</span>
            <span>{{ playback.duration.toFixed(2) }}s</span>
          </div>
        </div>

        <!-- Sliders -->
        <div class="slider-grid">
          <label class="slider-field">
            <span class="slider-label">
              <span>播放速度</span>
              <strong>{{ speed.toFixed(2) }}x</strong>
            </span>
            <input v-model.number="speed" type="range" class="range-input" min="0.25" max="2" step="0.05">
          </label>

          <label class="slider-field">
            <span class="slider-label">
              <span>銜接淡入淡出</span>
              <strong>{{ crossfade.toFixed(2) }}s</strong>
            </span>
            <input v-model.number="crossfade" type="range" class="range-input" min="0" max="0.8" step="0.04">
          </label>
        </div>

        <!-- Loop Mode -->
        <div class="segmented-control" role="group" aria-label="循環模式">
          <button
            v-for="opt in loopOptions"
            :key="opt.value"
            type="button"
            class="seg-btn"
            :class="{ 'is-active': loopMode === opt.value }"
            @click="loopMode = opt.value"
          >
            {{ opt.label }}
          </button>
        </div>
      </section>

      <!-- Animation Clips List -->
      <section class="panel-section">
        <div class="section-label-row">
          <h2>動作模組</h2>
          <span class="count-pill">{{ clips.length }} 組</span>
        </div>

        <div v-if="clips.length > 0" class="clip-grid">
          <button
            v-for="clip in clips"
            :key="clip.name"
            type="button"
            class="clip-btn"
            :class="{ 'is-active': activeClip === clip.name }"
            @click="playClip(clip.name)"
          >
            <span class="clip-main">
              <span class="clip-zh">{{ getClipZh(clip.name) }}</span>
              <span class="clip-en">{{ clip.name }}</span>
            </span>
            <span class="clip-dur">{{ clip.duration.toFixed(2) }}s</span>
          </button>
        </div>
        <p v-else class="empty-note">此模型未包含任何內建動畫模組。</p>
      </section>

      <!-- Sequence Shortcuts -->
      <section v-if="availableSequences.length > 0" class="panel-section">
        <div class="section-label-row">
          <h2>連續動作銜接測試</h2>
        </div>
        <div class="seq-list">
          <button
            v-for="seq in availableSequences"
            :key="seq.id"
            type="button"
            class="seq-btn"
            @click="viewerRef?.playSequence(seq.first, seq.then, seq.thenLoop)"
          >
            <span>{{ seq.label }}</span>
            <span class="seq-meta">{{ seq.first }} → {{ seq.then }}</span>
          </button>
        </div>
      </section>

      <!-- Camera & Studio Environment -->
      <section class="panel-section">
        <div class="section-label-row">
          <h2>視角預設</h2>
        </div>
        <div class="chip-row">
          <button
            v-for="cam in cameraPresets"
            :key="cam.value"
            type="button"
            class="mini-chip"
            @click="viewerRef?.setCameraPreset(cam.value)"
          >
            {{ cam.label }}
          </button>
        </div>

        <div class="section-label-row mt-md">
          <h2>背景風格</h2>
        </div>
        <div class="swatch-row">
          <button
            v-for="bg in backgroundPresets"
            :key="bg.value"
            type="button"
            class="swatch-btn"
            :class="{ 'is-active': backgroundPreset === bg.value }"
            @click="backgroundPreset = bg.value"
          >
            <span class="swatch-dot" :style="{ background: bg.swatch }" />
            {{ bg.label }}
          </button>
        </div>

        <div class="section-label-row mt-md">
          <h2>燈光模式</h2>
        </div>
        <div class="segmented-control">
          <button
            v-for="lt in lightingPresets"
            :key="lt.value"
            type="button"
            class="seg-btn"
            :class="{ 'is-active': lightingPreset === lt.value }"
            @click="lightingPreset = lt.value"
          >
            {{ lt.label }}
          </button>
        </div>

        <div class="toggle-grid mt-md">
          <label class="toggle-item">
            <input v-model="showGrid" type="checkbox">
            <span>地板網格</span>
          </label>
          <label class="toggle-item">
            <input v-model="showSkeleton" type="checkbox">
            <span>顯示骨架</span>
          </label>
          <label class="toggle-item">
            <input v-model="wireframe" type="checkbox">
            <span>線框模式</span>
          </label>
          <label class="toggle-item">
            <input v-model="autoRotate" type="checkbox">
            <span>自動旋轉</span>
          </label>
        </div>
      </section>

      <!-- Custom GLB Upload -->
      <section class="panel-section">
        <div class="section-label-row">
          <h2>測試其他模型</h2>
          <span v-if="modelStats" class="count-pill">{{ formatTris(modelStats.triangles) }} Tris</span>
        </div>
        <div class="upload-row">
          <label class="btn btn-secondary upload-btn">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            載入本地 .glb
            <input
              ref="fileInputRef"
              type="file"
              accept=".glb,.gltf"
              class="sr-only"
              @change="onFileSelected"
            >
          </label>
          <button
            v-if="isCustomModel"
            type="button"
            class="btn btn-secondary restore-btn"
            @click="restoreDefaultModel"
          >
            還原預設
          </button>
        </div>
      </section>
    </aside>
  </div>
</template>

<script setup lang="ts">
import type {
  BackgroundPreset,
  CameraPreset,
  ClipInfo,
  LightingPreset,
  LoopMode,
  ModelStats,
  PlaybackSnapshot
} from '~/components/MuseViewer.vue'

const DEFAULT_MODEL_URL = '/models/Cream_Plush-gyzagu.glb'
const DEFAULT_MODEL_NAME = 'Cream_Plush-gyzagu.glb'

const CLIP_LABELS: Record<string, string> = {
  Idle: '待機呼吸',
  Blink: '眨眼',
  Head_Tilt: '歪頭',
  Jump: '跳躍',
  Nod: '點頭',
  Raise_Hand: '舉手',
  Sit_Down: '坐下',
  Sit_Idle: '坐姿待機',
  Stand_Up: '站起',
  Wave: '揮手'
}

const viewerRef = ref<{
  playClip: (name: string, options?: { loopMode?: LoopMode, fade?: number }) => void
  playSequence: (firstClip: string, thenClip: string, thenLoop?: LoopMode) => void
  triggerBlink: () => void
  togglePlay: () => boolean
  stopAnimation: () => void
  seek: (time: number) => void
  setCameraPreset: (preset: CameraPreset) => void
  resetCamera: () => void
} | null>(null)

const fileInputRef = ref<HTMLInputElement | null>(null)

const currentModelUrl = ref(DEFAULT_MODEL_URL)
const currentModelName = ref(DEFAULT_MODEL_NAME)
let activeObjectUrl: string | null = null
const isCustomModel = computed(() => currentModelUrl.value !== DEFAULT_MODEL_URL)

const clips = ref<ClipInfo[]>([])
const modelStats = ref<ModelStats | null>(null)
const activeClip = ref<string | null>(null)
const playback = ref<PlaybackSnapshot>({
  clipName: null,
  currentTime: 0,
  duration: 0,
  isPlaying: false
})

const speed = ref(1)
const crossfade = ref(0.28)
const loopMode = ref<LoopMode>('repeat')
const backgroundPreset = ref<BackgroundPreset>('cream')
const lightingPreset = ref<LightingPreset>('studio')
const showGrid = ref(true)
const showSkeleton = ref(false)
const wireframe = ref(false)
const autoRotate = ref(false)

const loopOptions: { value: LoopMode, label: string }[] = [
  { value: 'repeat', label: '循環' },
  { value: 'once', label: '單次停留' },
  { value: 'once-idle', label: '播完回待機' }
]

const cameraPresets: { value: CameraPreset, label: string }[] = [
  { value: 'front', label: '正面' },
  { value: 'threeQuarter', label: '3/4' },
  { value: 'side', label: '側面' },
  { value: 'back', label: '背面' },
  { value: 'closeup', label: '臉部特寫' }
]

const backgroundPresets: { value: BackgroundPreset, label: string, swatch: string }[] = [
  { value: 'cream', label: '暖米白', swatch: '#f2ece2' },
  { value: 'mist', label: '柔霧灰', swatch: '#e8ebef' },
  { value: 'dark', label: '暗房', swatch: '#24242c' },
  { value: 'sky', label: '天青', swatch: '#e3eff6' }
]

const lightingPresets: { value: LightingPreset, label: string }[] = [
  { value: 'studio', label: '柔和攝影棚' },
  { value: 'daylight', label: '溫暖日光' },
  { value: 'rim', label: '輪廓光' }
]

const activeClipLabel = computed(() => {
  if (!activeClip.value) return '未播放'
  return CLIP_LABELS[activeClip.value] ? `${CLIP_LABELS[activeClip.value]} (${activeClip.value})` : activeClip.value
})

const allSequences: { id: string, label: string, first: string, then: string, thenLoop: LoopMode }[] = [
  { id: 'sit', label: '坐下並保持待機', first: 'Sit_Down', then: 'Sit_Idle', thenLoop: 'repeat' },
  { id: 'stand', label: '站起並回到待機', first: 'Stand_Up', then: 'Idle', thenLoop: 'repeat' },
  { id: 'wave', label: '揮手後回待機', first: 'Wave', then: 'Idle', thenLoop: 'repeat' },
  { id: 'jump', label: '跳躍後回待機', first: 'Jump', then: 'Idle', thenLoop: 'repeat' }
]

const availableSequences = computed(() =>
  allSequences.filter(seq => hasClip(seq.first) && hasClip(seq.then))
)

function hasClip(name: string) {
  return clips.value.some(c => c.name === name)
}

function getClipZh(name: string) {
  return CLIP_LABELS[name] ?? name.replaceAll('_', ' ')
}

function formatTris(tris: number) {
  if (tris >= 1000) return `${(tris / 1000).toFixed(1)}k`
  return `${tris}`
}

function onClipsLoaded(loaded: ClipInfo[]) {
  clips.value = loaded
}

function onStatsLoaded(stats: ModelStats) {
  modelStats.value = stats
}

function onPlaybackUpdate(snapshot: PlaybackSnapshot) {
  playback.value = snapshot
}

function onClipChanged(name: string | null) {
  activeClip.value = name
}

function playClip(name: string) {
  viewerRef.value?.playClip(name, { loopMode: loopMode.value, fade: crossfade.value })
}

function onTogglePlay() {
  viewerRef.value?.togglePlay()
}

function onSeek(e: Event) {
  const value = Number((e.target as HTMLInputElement).value)
  viewerRef.value?.seek(value)
}

function onFileSelected(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) loadLocalFile(file)
  input.value = ''
}

function loadLocalFile(file: File) {
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl)
  }
  activeObjectUrl = URL.createObjectURL(file)
  currentModelUrl.value = activeObjectUrl
  currentModelName.value = file.name
}

function restoreDefaultModel() {
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl)
    activeObjectUrl = null
  }
  currentModelUrl.value = DEFAULT_MODEL_URL
  currentModelName.value = DEFAULT_MODEL_NAME
}

onBeforeUnmount(() => {
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl)
    activeObjectUrl = null
  }
})

useHead({
  title: 'Muse 3D 動作測試 — Muse Room'
})
</script>

<style scoped>
.muse-workspace {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 370px;
  height: calc(100vh - var(--header-height));
  min-height: 600px;
  overflow: hidden;
}

.stage-pane {
  position: relative;
  min-width: 0;
  height: 100%;
  background: #f2ece2;
}

.viewer-fallback {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 0.92rem;
}

.inspector-pane {
  height: 100%;
  overflow-y: auto;
  background: var(--bg-elevated);
  border-left: 1px solid var(--border);
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.inspector-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border);
}

.panel-eyebrow {
  display: block;
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--accent);
  margin-bottom: 2px;
}

.inspector-header h1 {
  font-size: 1.18rem;
  letter-spacing: -0.02em;
}

.blink-btn {
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid #ecc6b6;
  background: var(--accent-soft);
  color: var(--accent-hover);
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.12s ease, background-color 0.15s ease;
}

.blink-btn:hover {
  background: #f2d5c7;
}

.blink-btn:active {
  transform: scale(0.95);
}

.panel-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}

.panel-section:last-child {
  border-bottom: none;
  padding-bottom: 6px;
}

.section-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.section-label-row h2 {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--text-muted);
  letter-spacing: 0.02em;
}

.mt-md {
  margin-top: 6px;
}

.active-clip-tag,
.count-pill {
  font-size: 0.72rem;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--bg-subtle);
  color: var(--text-muted);
}

.transport-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 8px;
}

.transport-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 9px 14px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--bg);
  color: var(--text);
  font-size: 0.86rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.transport-btn:hover {
  background: var(--bg-subtle);
}

.transport-primary {
  background: var(--text);
  border-color: var(--text);
  color: #fff;
}

.transport-primary:hover {
  background: #3d342f;
}

.scrubber-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.range-input {
  width: 100%;
  accent-color: var(--accent);
  cursor: pointer;
}

.time-row {
  display: flex;
  justify-content: space-between;
  font-size: 0.74rem;
  color: var(--text-soft);
  font-variant-numeric: tabular-nums;
}

.slider-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.slider-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.slider-label {
  display: flex;
  justify-content: space-between;
  font-size: 0.76rem;
  color: var(--text-muted);
}

.slider-label strong {
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.segmented-control {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: 4px;
  padding: 3px;
  background: var(--bg-subtle);
  border-radius: 10px;
}

.seg-btn {
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 0.76rem;
  font-weight: 600;
  padding: 6px 8px;
  border-radius: 7px;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}

.seg-btn:hover {
  color: var(--text);
}

.seg-btn.is-active {
  background: var(--bg-elevated);
  color: var(--text);
  box-shadow: var(--shadow-sm);
}

.clip-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.clip-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 9px 11px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, transform 0.1s ease;
}

.clip-btn:hover {
  border-color: var(--border-strong);
  background: var(--bg-subtle);
}

.clip-btn.is-active {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.clip-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.clip-zh {
  font-size: 0.84rem;
  font-weight: 700;
  line-height: 1.25;
}

.clip-en {
  font-size: 0.69rem;
  color: var(--text-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.clip-btn.is-active .clip-en {
  color: var(--accent-hover);
}

.clip-dur {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--text-soft);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.seq-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.seq-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 11px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg);
  font-size: 0.81rem;
  font-weight: 600;
  color: var(--text);
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.seq-btn:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.seq-meta {
  font-size: 0.7rem;
  font-weight: 500;
  color: var(--text-soft);
}

.chip-row,
.swatch-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.mini-chip {
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text);
  font-size: 0.76rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.mini-chip:hover {
  background: var(--bg-subtle);
  border-color: var(--border-strong);
}

.swatch-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-muted);
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
}

.swatch-btn.is-active {
  border-color: var(--accent);
  color: var(--text);
  background: var(--accent-soft);
}

.swatch-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1px solid rgba(0, 0, 0, 0.15);
}

.toggle-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.toggle-item {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.8rem;
  color: var(--text);
  cursor: pointer;
  user-select: none;
}

.toggle-item input {
  accent-color: var(--accent);
  width: 15px;
  height: 15px;
  cursor: pointer;
}

.upload-row {
  display: flex;
  gap: 8px;
}

.upload-btn {
  flex: 1;
  font-size: 0.82rem;
  padding: 8px 12px;
}

.restore-btn {
  font-size: 0.82rem;
  padding: 8px 12px;
}

.empty-note {
  font-size: 0.82rem;
  color: var(--text-soft);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (max-width: 960px) {
  .muse-workspace {
    grid-template-columns: 1fr;
    height: auto;
    overflow: visible;
  }

  .stage-pane {
    height: 62vh;
    min-height: 400px;
  }

  .inspector-pane {
    height: auto;
    border-left: none;
    border-top: 1px solid var(--border);
  }
}
</style>
