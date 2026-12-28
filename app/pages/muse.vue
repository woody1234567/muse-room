<template>
  <div class="viewer-shell" :class="{ 'is-panel-collapsed': !panelOpen }">
    <!-- Main 3D Viewport -->
    <section class="stage-pane" aria-label="3D 模型預覽視窗">
      <ClientOnly>
        <MuseViewer
          ref="viewerRef"
          :model-url="currentModelUrl"
          :model-name="currentModelName"
          :background-preset="backgroundPreset"
          :custom-bg-color="customBgColor"
          :lighting-preset="lightingPreset"
          :tone-mapping="toneMapping"
          :exposure="exposure"
          :env-intensity="envIntensity"
          :direct-intensity="directIntensity"
          :ambient-intensity="ambientIntensity"
          :fov="fov"
          :show-grid="showGrid"
          :show-axes="showAxes"
          :show-skeleton="showSkeleton"
          :show-bounding-box="showBoundingBox"
          :wireframe="wireframe"
          :auto-rotate="autoRotate"
          :speed="speed"
          :crossfade="crossfade"
          :loop-mode="loopMode"
          @clips-loaded="onClipsLoaded"
          @morph-targets-loaded="onMorphTargetsLoaded"
          @stats-loaded="onStatsLoaded"
          @playback-update="onPlaybackUpdate"
          @clip-changed="onClipChanged"
          @file-dropped="loadLocalFile"
        />
        <template #fallback>
          <div class="viewer-fallback">
            <p>正在初始化 Three.js glTF Viewer...</p>
          </div>
        </template>
      </ClientOnly>

      <!-- Floating Top-Right Toolbar -->
      <div class="stage-actions">
        <button
          type="button"
          class="floating-btn"
          title="重設視角"
          @click="viewerRef?.resetCamera()"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5" />
          </svg>
          <span>重設視角</span>
        </button>
        <button
          type="button"
          class="floating-btn"
          :aria-expanded="panelOpen"
          :title="panelOpen ? '收合控制面板' : '展開控制面板'"
          @click="panelOpen = !panelOpen"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <line x1="15" y1="3" x2="15" y2="21" />
          </svg>
          <span>{{ panelOpen ? '收合面板' : '控制面板' }}</span>
        </button>
      </div>
    </section>

    <!-- Right glTF Viewer Inspector Panel -->
    <aside v-show="panelOpen" class="inspector-pane" aria-label="glTF Viewer 控制面板">
      <!-- Header + Model Loader -->
      <div class="inspector-header">
        <div class="header-top">
          <div>
            <span class="panel-eyebrow">glTF Viewer</span>
            <h1>Muse 模型檢視台</h1>
          </div>
        </div>
        <div class="loader-row">
          <label class="loader-btn">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            開啟 .glb / .gltf
            <input
              type="file"
              accept=".glb,.gltf"
              class="sr-only"
              @change="onFileSelected"
            >
          </label>
          <button
            v-if="isCustomModel"
            type="button"
            class="loader-btn loader-btn-ghost"
            @click="restoreDefaultModel"
          >
            還原預設
          </button>
        </div>
      </div>

      <div class="folder-stack">
        <!-- 1. Animation Folder (Dynamic Dropdown) -->
        <details class="folder" open>
          <summary class="folder-summary">
            <span>動作模組 (Animation)</span>
            <span class="badge">{{ clips.length }}</span>
          </summary>
          <div class="folder-body">
            <template v-if="clips.length > 0">
              <div class="field-group">
                <label for="clip-select" class="field-label">
                  <span>選擇動作</span>
                  <span v-if="selectedClipMeta" class="mono-dim">{{ selectedClipMeta.duration.toFixed(2) }}s · {{ selectedClipMeta.trackCount }} tracks</span>
                </label>
                <div class="select-stepper">
                  <button
                    type="button"
                    class="step-btn"
                    title="上一個動作"
                    :disabled="clips.length < 2"
                    @click="stepClip(-1)"
                  >
                    ‹
                  </button>
                  <select
                    id="clip-select"
                    class="select-input"
                    :value="activeClip ?? ''"
                    @change="onSelectClip"
                  >
                    <option value="" disabled>
                      請選擇動作模組...
                    </option>
                    <option
                      v-for="clip in clips"
                      :key="clip.name"
                      :value="clip.name"
                    >
                      {{ clip.name }} ({{ clip.duration.toFixed(2) }}s)
                    </option>
                  </select>
                  <button
                    type="button"
                    class="step-btn"
                    title="下一個動作"
                    :disabled="clips.length < 2"
                    @click="stepClip(1)"
                  >
                    ›
                  </button>
                </div>
              </div>

              <!-- Transport Controls -->
              <div class="transport-row">
                <button type="button" class="transport-btn transport-primary" @click="viewerRef?.togglePlay()">
                  <svg v-if="playback.isPlaying" width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                    <rect x="6" y="4" width="4" height="16" rx="1" />
                    <rect x="14" y="4" width="4" height="16" rx="1" />
                  </svg>
                  <svg v-else width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                    <polygon points="6 4 20 12 6 20 6 4" />
                  </svg>
                  {{ playback.isPlaying ? '暫停' : '播放' }}
                </button>
                <button type="button" class="transport-btn" @click="viewerRef?.stopAnimation()">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                    <rect x="5" y="5" width="14" height="14" rx="2" />
                  </svg>
                  停止
                </button>
              </div>

              <!-- Scrubber -->
              <div class="field-group">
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
                <div class="time-row mono-dim">
                  <span>{{ playback.currentTime.toFixed(2) }}s</span>
                  <span>{{ playback.duration.toFixed(2) }}s</span>
                </div>
              </div>

              <!-- Speed & Crossfade -->
              <div class="slider-row">
                <span class="slider-title">播放速度</span>
                <input v-model.number="speed" type="range" class="range-input" min="0.1" max="2.5" step="0.05">
                <span class="slider-val">{{ speed.toFixed(2) }}x</span>
              </div>

              <div class="slider-row">
                <span class="slider-title">淡入淡出</span>
                <input v-model.number="crossfade" type="range" class="range-input" min="0" max="1" step="0.05">
                <span class="slider-val">{{ crossfade.toFixed(2) }}s</span>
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

              <!-- Dynamic Overlay Trigger -->
              <div class="field-group divider-top">
                <label for="overlay-select" class="field-label">
                  <span>疊加觸發 (Overlay)</span>
                  <span class="mono-dim">單次疊播</span>
                </label>
                <div class="overlay-row">
                  <select id="overlay-select" v-model="overlayClip" class="select-input">
                    <option v-for="clip in clips" :key="clip.name" :value="clip.name">
                      {{ clip.name }}
                    </option>
                  </select>
                  <button
                    type="button"
                    class="transport-btn trigger-btn"
                    :disabled="!overlayClip"
                    @click="triggerOverlay"
                  >
                    觸發
                  </button>
                </div>
              </div>
            </template>
            <p v-else class="empty-note">
              此模型未包含任何內建動畫模組 (Animations)。
            </p>
          </div>
        </details>

        <!-- 2. Morph Targets / Expressions Folder (Dynamic) -->
        <details class="folder" :open="morphGroups.length > 0">
          <summary class="folder-summary">
            <span>表情 / 形變 (Morph Targets)</span>
            <span class="badge">{{ totalMorphTargets }}</span>
          </summary>
          <div class="folder-body">
            <template v-if="morphGroups.length > 0">
              <div class="morph-toolbar">
                <span class="mono-dim">共 {{ morphGroups.length }} 個網格</span>
                <button type="button" class="text-btn" @click="resetAllMorphs">
                  全部歸零
                </button>
              </div>
              <div v-for="group in morphGroups" :key="group.meshUuid" class="morph-group">
                <div class="morph-group-title">
                  {{ group.meshName }}
                </div>
                <div
                  v-for="target in group.targets"
                  :key="`${group.meshUuid}-${target.index}`"
                  class="slider-row"
                >
                  <span class="slider-title" :title="target.name">{{ target.name }}</span>
                  <input
                    type="range"
                    class="range-input"
                    min="0"
                    max="1"
                    step="0.01"
                    :value="target.value"
                    @input="onMorphInput(group.meshUuid, target, $event)"
                  >
                  <span class="slider-val">{{ target.value.toFixed(2) }}</span>
                </div>
              </div>
            </template>
            <p v-else class="empty-note">
              此模型目前無 Morph Targets / Blend Shapes。未來模型新增表情權重後會自動出現滑桿。
            </p>
          </div>
        </details>

        <!-- 3. Display Folder -->
        <details class="folder" open>
          <summary class="folder-summary">
            <span>顯示設定 (Display)</span>
          </summary>
          <div class="folder-body">
            <div class="field-group">
              <span class="field-label">背景顏色</span>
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
                <label class="swatch-btn color-picker-btn" :class="{ 'is-active': backgroundPreset === 'custom' }">
                  <input
                    v-model="customBgColor"
                    type="color"
                    class="color-input"
                    @input="backgroundPreset = 'custom'"
                  >
                  自訂
                </label>
              </div>
            </div>

            <div class="toggle-grid">
              <label class="toggle-item">
                <input v-model="showGrid" type="checkbox">
                <span>網格 (Grid)</span>
              </label>
              <label class="toggle-item">
                <input v-model="showAxes" type="checkbox">
                <span>座標軸 (Axes)</span>
              </label>
              <label class="toggle-item">
                <input v-model="showSkeleton" type="checkbox">
                <span>骨架 (Skeleton)</span>
              </label>
              <label class="toggle-item">
                <input v-model="showBoundingBox" type="checkbox">
                <span>邊界框 (Box)</span>
              </label>
              <label class="toggle-item">
                <input v-model="wireframe" type="checkbox">
                <span>線框 (Wireframe)</span>
              </label>
              <label class="toggle-item">
                <input v-model="autoRotate" type="checkbox">
                <span>自動旋轉</span>
              </label>
            </div>
          </div>
        </details>

        <!-- 4. Lighting Folder -->
        <details class="folder">
          <summary class="folder-summary">
            <span>燈光與渲染 (Lighting)</span>
          </summary>
          <div class="folder-body">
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

            <div class="field-group">
              <label for="tonemap-select" class="field-label">色調映射 (Tone Mapping)</label>
              <select id="tonemap-select" v-model="toneMapping" class="select-input">
                <option value="aces">ACES Filmic</option>
                <option value="linear">Linear</option>
                <option value="reinhard">Reinhard</option>
                <option value="cineon">Cineon</option>
              </select>
            </div>

            <div class="slider-row">
              <span class="slider-title">曝光</span>
              <input v-model.number="exposure" type="range" class="range-input" min="0.2" max="2.5" step="0.05">
              <span class="slider-val">{{ exposure.toFixed(2) }}</span>
            </div>

            <div class="slider-row">
              <span class="slider-title">環境光</span>
              <input v-model.number="envIntensity" type="range" class="range-input" min="0" max="2" step="0.05">
              <span class="slider-val">{{ envIntensity.toFixed(2) }}</span>
            </div>

            <div class="slider-row">
              <span class="slider-title">主燈強度</span>
              <input v-model.number="directIntensity" type="range" class="range-input" min="0" max="2.5" step="0.05">
              <span class="slider-val">{{ directIntensity.toFixed(2) }}</span>
            </div>

            <div class="slider-row">
              <span class="slider-title">補光強度</span>
              <input v-model.number="ambientIntensity" type="range" class="range-input" min="0" max="2.5" step="0.05">
              <span class="slider-val">{{ ambientIntensity.toFixed(2) }}</span>
            </div>
          </div>
        </details>

        <!-- 5. Camera Folder -->
        <details class="folder">
          <summary class="folder-summary">
            <span>鏡頭 (Camera)</span>
          </summary>
          <div class="folder-body">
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
            <div class="slider-row">
              <span class="slider-title">視角 FOV</span>
              <input v-model.number="fov" type="range" class="range-input" min="20" max="75" step="1">
              <span class="slider-val">{{ fov }}°</span>
            </div>
          </div>
        </details>

        <!-- 6. Model Info Folder -->
        <details class="folder">
          <summary class="folder-summary">
            <span>模型資訊 (Info)</span>
          </summary>
          <div class="folder-body">
            <dl v-if="modelStats" class="info-grid">
              <div class="info-item">
                <dt>網格 (Meshes)</dt>
                <dd>{{ modelStats.meshes }}</dd>
              </div>
              <div class="info-item">
                <dt>骨架關節 (Joints)</dt>
                <dd>{{ modelStats.joints }}</dd>
              </div>
              <div class="info-item">
                <dt>三角形 (Triangles)</dt>
                <dd>{{ modelStats.triangles.toLocaleString() }}</dd>
              </div>
              <div class="info-item">
                <dt>頂點 (Vertices)</dt>
                <dd>{{ modelStats.vertices.toLocaleString() }}</dd>
              </div>
              <div class="info-item">
                <dt>材質 (Materials)</dt>
                <dd>{{ modelStats.materials }}</dd>
              </div>
              <div class="info-item">
                <dt>貼圖 (Textures)</dt>
                <dd>{{ modelStats.textures }}</dd>
              </div>
              <div class="info-item">
                <dt>動畫 (Animations)</dt>
                <dd>{{ modelStats.clips }}</dd>
              </div>
              <div class="info-item">
                <dt>表情 (Morphs)</dt>
                <dd>{{ modelStats.morphTargetCount }}</dd>
              </div>
            </dl>
            <p v-else class="empty-note">尚無模型資訊。</p>
          </div>
        </details>
      </div>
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
  MorphTargetGroup,
  MorphTargetItem,
  PlaybackSnapshot,
  ToneMappingMode
} from '~/components/MuseViewer.vue'

const DEFAULT_MODEL_URL = '/models/Cream_Plush_v2.glb'
const DEFAULT_MODEL_NAME = 'Cream_Plush_v2.glb'

const viewerRef = ref<{
  playClip: (name: string, options?: { loopMode?: LoopMode, fade?: number }) => void
  triggerOverlayClip: (name: string) => void
  setMorphTarget: (meshUuid: string, index: number, value: number) => void
  resetMorphTargets: () => void
  togglePlay: () => boolean
  stopAnimation: () => void
  seek: (time: number) => void
  setCameraPreset: (preset: CameraPreset) => void
  resetCamera: () => void
} | null>(null)

const panelOpen = ref(true)

const currentModelUrl = ref(DEFAULT_MODEL_URL)
const currentModelName = ref(DEFAULT_MODEL_NAME)
let activeObjectUrl: string | null = null
const isCustomModel = computed(() => currentModelUrl.value !== DEFAULT_MODEL_URL)

// Dynamic data populated directly from the loaded GLB/GLTF
const clips = ref<ClipInfo[]>([])
const morphGroups = ref<MorphTargetGroup[]>([])
const modelStats = ref<ModelStats | null>(null)
const activeClip = ref<string | null>(null)
const overlayClip = ref<string>('')

const playback = ref<PlaybackSnapshot>({
  clipName: null,
  currentTime: 0,
  duration: 0,
  isPlaying: false
})

// Playback settings
const speed = ref(1)
const crossfade = ref(0.25)
const loopMode = ref<LoopMode>('repeat')

// Display settings
const backgroundPreset = ref<BackgroundPreset>('cream')
const customBgColor = ref('#f2ece2')
const showGrid = ref(true)
const showAxes = ref(false)
const showSkeleton = ref(false)
const showBoundingBox = ref(false)
const wireframe = ref(false)
const autoRotate = ref(false)

// Lighting & rendering settings
const lightingPreset = ref<LightingPreset>('studio')
const toneMapping = ref<ToneMappingMode>('aces')
const exposure = ref(1.0)
const envIntensity = ref(0.65)
const directIntensity = ref(1.0)
const ambientIntensity = ref(1.0)
const fov = ref(34)

const loopOptions: { value: LoopMode, label: string }[] = [
  { value: 'repeat', label: '循環' },
  { value: 'once', label: '單次' },
  { value: 'pingpong', label: '往返' }
]

const cameraPresets: { value: CameraPreset, label: string }[] = [
  { value: 'front', label: '正面' },
  { value: 'threeQuarter', label: '3/4' },
  { value: 'side', label: '側面' },
  { value: 'back', label: '背面' },
  { value: 'closeup', label: '特寫' }
]

const backgroundPresets: { value: Exclude<BackgroundPreset, 'custom'>, label: string, swatch: string }[] = [
  { value: 'cream', label: '米白', swatch: '#f2ece2' },
  { value: 'mist', label: '霧灰', swatch: '#e8ebef' },
  { value: 'dark', label: '暗房', swatch: '#24242c' },
  { value: 'sky', label: '天青', swatch: '#e3eff6' }
]

const lightingPresets: { value: LightingPreset, label: string }[] = [
  { value: 'studio', label: '攝影棚' },
  { value: 'daylight', label: '日光' },
  { value: 'rim', label: '輪廓光' },
  { value: 'neutral', label: '中性' }
]

const selectedClipMeta = computed(() =>
  clips.value.find(c => c.name === activeClip.value) ?? null
)

const totalMorphTargets = computed(() =>
  morphGroups.value.reduce((sum, g) => sum + g.targets.length, 0)
)

function onClipsLoaded(loaded: ClipInfo[]) {
  clips.value = loaded
  if (loaded.length === 0) {
    overlayClip.value = ''
    return
  }
  const preferredOverlay = loaded.find(c => /blink/i.test(c.name))
  overlayClip.value = preferredOverlay ? preferredOverlay.name : loaded[0]!.name
}

function onMorphTargetsLoaded(groups: MorphTargetGroup[]) {
  morphGroups.value = groups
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

function onSelectClip(e: Event) {
  const name = (e.target as HTMLSelectElement).value
  if (!name) return
  viewerRef.value?.playClip(name, { loopMode: loopMode.value, fade: crossfade.value })
}

function stepClip(delta: number) {
  if (clips.value.length === 0) return
  const currentIdx = clips.value.findIndex(c => c.name === activeClip.value)
  const nextIdx = currentIdx === -1
    ? 0
    : (currentIdx + delta + clips.value.length) % clips.value.length
  const next = clips.value[nextIdx]
  if (next) {
    viewerRef.value?.playClip(next.name, { loopMode: loopMode.value, fade: crossfade.value })
  }
}

function triggerOverlay() {
  if (!overlayClip.value) return
  viewerRef.value?.triggerOverlayClip(overlayClip.value)
}

function onSeek(e: Event) {
  const value = Number((e.target as HTMLInputElement).value)
  viewerRef.value?.seek(value)
}

function onMorphInput(meshUuid: string, target: MorphTargetItem, e: Event) {
  const value = Number((e.target as HTMLInputElement).value)
  target.value = value
  viewerRef.value?.setMorphTarget(meshUuid, target.index, value)
}

function resetAllMorphs() {
  morphGroups.value.forEach((group) => {
    group.targets.forEach((t) => {
      t.value = 0
    })
  })
  viewerRef.value?.resetMorphTargets()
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
  title: 'Muse glTF Viewer — Muse Room'
})
</script>

<style scoped>
.viewer-shell {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  height: calc(100vh - var(--header-height));
  min-height: 580px;
  overflow: hidden;
}

.viewer-shell.is-panel-collapsed {
  grid-template-columns: minmax(0, 1fr);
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

.stage-actions {
  position: absolute;
  top: 14px;
  right: 14px;
  z-index: 12;
  display: flex;
  gap: 8px;
}

.floating-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(255, 253, 249, 0.88);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(42, 36, 32, 0.12);
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--text);
  cursor: pointer;
  box-shadow: var(--shadow-sm);
  transition: background-color 0.15s ease;
}

.floating-btn:hover {
  background: #fff;
}

.inspector-pane {
  height: 100%;
  overflow-y: auto;
  background: var(--bg-elevated);
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
}

.inspector-header {
  padding: 16px 16px 14px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.panel-eyebrow {
  display: block;
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--accent);
}

.inspector-header h1 {
  font-size: 1.05rem;
  letter-spacing: -0.02em;
}

.loader-row {
  display: flex;
  gap: 8px;
}

.loader-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--bg);
  color: var(--text);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.loader-btn:hover {
  background: var(--bg-subtle);
}

.loader-btn-ghost {
  flex: 0 0 auto;
  background: transparent;
}

.folder-stack {
  display: flex;
  flex-direction: column;
}

.folder {
  border-bottom: 1px solid var(--border);
}

.folder-summary {
  list-style: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--text);
  background: rgba(237, 231, 222, 0.36);
  cursor: pointer;
  user-select: none;
  transition: background-color 0.15s ease;
}

.folder-summary::-webkit-details-marker {
  display: none;
}

.folder-summary::before {
  content: '▸';
  display: inline-block;
  margin-right: 7px;
  font-size: 0.72rem;
  color: var(--text-soft);
  transition: transform 0.15s ease;
}

.folder[open] > .folder-summary::before {
  transform: rotate(90deg);
}

.folder-summary > span:first-of-type {
  flex: 1;
}

.folder-summary:hover {
  background: rgba(237, 231, 222, 0.65);
}

.folder-body {
  padding: 12px 16px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.badge {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--bg-subtle);
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--text-muted);
}

.mono-dim {
  font-size: 0.7rem;
  font-weight: 500;
  color: var(--text-soft);
  font-variant-numeric: tabular-nums;
}

.select-stepper {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) 30px;
  gap: 4px;
}

.select-input {
  width: 100%;
  height: 32px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--bg);
  color: var(--text);
  font-size: 0.79rem;
  font-weight: 600;
  outline: none;
  cursor: pointer;
}

.select-input:focus {
  border-color: var(--accent);
}

.step-btn {
  height: 32px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--bg);
  color: var(--text);
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.step-btn:hover:not(:disabled) {
  background: var(--bg-subtle);
}

.step-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.transport-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 6px;
}

.transport-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--bg);
  color: var(--text);
  font-size: 0.79rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.transport-btn:hover:not(:disabled) {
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

.range-input {
  width: 100%;
  accent-color: var(--accent);
  cursor: pointer;
}

.time-row {
  display: flex;
  justify-content: space-between;
}

.slider-row {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr) 44px;
  align-items: center;
  gap: 8px;
}

.slider-title {
  font-size: 0.74rem;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.slider-val {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--text);
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.segmented-control {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: 3px;
  padding: 3px;
  background: var(--bg-subtle);
  border-radius: 9px;
}

.seg-btn {
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 0.73rem;
  font-weight: 600;
  padding: 5px 6px;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.seg-btn:hover {
  color: var(--text);
}

.seg-btn.is-active {
  background: var(--bg-elevated);
  color: var(--text);
  box-shadow: var(--shadow-sm);
}

.divider-top {
  padding-top: 10px;
  border-top: 1px dashed var(--border);
}

.overlay-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px;
}

.trigger-btn {
  background: var(--accent-soft);
  border-color: #ecc6b6;
  color: var(--accent-hover);
}

.trigger-btn:hover:not(:disabled) {
  background: #f2d5c7;
}

.morph-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.text-btn {
  border: none;
  background: transparent;
  padding: 0;
  color: var(--accent);
  font-size: 0.73rem;
  font-weight: 600;
  cursor: pointer;
}

.text-btn:hover {
  text-decoration: underline;
}

.morph-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--border);
}

.morph-group-title {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text);
}

.swatch-row,
.chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.swatch-btn,
.mini-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 9px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text);
  font-size: 0.73rem;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.swatch-btn:hover,
.mini-chip:hover {
  background: var(--bg-subtle);
}

.swatch-btn.is-active {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.swatch-dot {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 1px solid rgba(42, 36, 32, 0.2);
}

.color-picker-btn {
  gap: 4px;
}

.color-input {
  width: 14px;
  height: 14px;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}

.toggle-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 7px;
}

.toggle-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg);
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--text);
  cursor: pointer;
  user-select: none;
}

.toggle-item input {
  accent-color: var(--accent);
  margin: 0;
}

.info-grid {
  margin: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.info-item {
  padding: 7px 9px;
  border-radius: var(--radius-sm);
  background: var(--bg);
  border: 1px solid var(--border);
}

.info-item dt {
  font-size: 0.68rem;
  color: var(--text-soft);
  margin-bottom: 2px;
}

.info-item dd {
  margin: 0;
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.empty-note {
  font-size: 0.76rem;
  color: var(--text-soft);
  line-height: 1.5;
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

@media (max-width: 900px) {
  .viewer-shell {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(420px, 56vh) auto;
    height: auto;
    overflow: visible;
  }

  .inspector-pane {
    border-left: none;
    border-top: 1px solid var(--border);
    max-height: none;
  }
}
</style>
