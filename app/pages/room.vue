<template>
  <div class="room-shell" :class="{ 'is-panel-collapsed': !panelOpen }">
    <!-- Main 3D Room Viewport -->
    <section class="stage-pane" aria-label="Muse 的 3D 房間">
      <ClientOnly>
        <MuseRoomScene
          ref="roomRef"
          :time-of-day="timeOfDay"
          :camera-mode="cameraMode"
          :move-speed="moveSpeed"
          :lamp-on="lampOn"
          :show-collision-debug="showCollisionDebug"
          @state-change="onStateChange"
          @position-change="onPositionChange"
          @nearby-change="onNearbyChange"
          @clips-ready="onClipsReady"
          @interactables-change="onInteractablesChange"
          @active-interaction-change="onActiveInteractionChange"
        />
        <template #fallback>
          <div class="room-fallback">
            <p>正在初始化 Muse 的 3D 房間...</p>
          </div>
        </template>
      </ClientOnly>

      <!-- Floating Top-Right Toolbar -->
      <div class="stage-actions">
        <button
          type="button"
          class="floating-btn"
          title="重設鏡頭"
          @click="roomRef?.resetCamera()"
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
          <span>{{ panelOpen ? '收合面板' : '房間控制' }}</span>
        </button>
      </div>
    </section>

    <!-- Right Control Panel -->
    <aside v-show="panelOpen" class="control-pane" aria-label="房間互動控制面板">
      <div class="panel-header">
        <span class="panel-eyebrow">Interactive 3D Room</span>
        <h1>Muse 的小房間</h1>
        <p class="panel-desc">
          使用 <strong>WASD / 方向鍵</strong> 或 <strong>點擊地板</strong> 操作 Muse 自由探索房間，靠近床或書桌可互動！
        </p>
      </div>

      <div class="panel-body">
        <!-- Live Status -->
        <div class="section-card">
          <div class="section-title-row">
            <span class="section-title">目前狀態</span>
            <span class="state-chip">{{ currentStateLabel }}</span>
          </div>
          <div class="coords-row tabular">
            <span>X: {{ musePos.x.toFixed(2) }}m</span>
            <span>Z: {{ musePos.z.toFixed(2) }}m</span>
          </div>
          <div class="quick-row">
            <button type="button" class="mini-btn" @click="roomRef?.triggerJump()">跳躍 (Space)</button>
            <button type="button" class="mini-btn" @click="roomRef?.resetMusePosition()">回到中央</button>
          </div>
        </div>

        <!-- Dynamic Object Interactions -->
        <div v-if="interactables.length > 0" class="section-card">
          <div class="section-title-row">
            <span class="section-title">房間物件互動</span>
            <span v-if="activeInteraction" class="state-chip">
              {{ activeInteraction.isApproaching ? '前往中' : '互動中' }}
            </span>
          </div>
          <div class="interactable-grid">
            <button
              v-for="item in interactables"
              :key="item.key"
              type="button"
              class="interactable-btn"
              :class="{ 'is-active': item.isOccupied, 'is-approaching': item.isApproaching }"
              @click="roomRef?.triggerInteractable(item.key)"
            >
              <span class="interactable-icon" aria-hidden="true">{{ item.icon }}</span>
              <span class="interactable-label">{{ item.isOccupied ? item.exitLabel : item.label }}</span>
            </button>
          </div>
          <button
            v-if="activeInteraction"
            type="button"
            class="stand-btn"
            @click="roomRef?.wakeUpOrStand()"
          >
            {{ activeInteraction.isApproaching ? '取消前往' : activeInteraction.exitLabel }}
          </button>
        </div>

        <!-- Emotes & Actions -->
        <div class="section-card">
          <div class="section-title-row">
            <span class="section-title">互動動作</span>
          </div>
          <div class="emote-grid">
            <button
              v-for="emote in emotes"
              :key="emote.clip"
              type="button"
              class="emote-btn"
              :class="{ 'is-active': currentState === emote.clip }"
              :disabled="!availableClips.includes(emote.clip)"
              @click="triggerEmote(emote.clip)"
            >
              <span class="emote-icon" aria-hidden="true">{{ emote.icon }}</span>
              <span>{{ emote.label }}</span>
            </button>
          </div>
          <button
            v-if="!activeInteraction && (currentState === 'Sleep' || currentState === 'Sit_Idle' || currentState === 'Sit_Down')"
            type="button"
            class="stand-btn"
            @click="roomRef?.wakeUpOrStand()"
          >
            {{ currentState === 'Sleep' ? '叫醒 Muse' : '讓 Muse 站起來' }}
          </button>
        </div>

        <!-- Time of Day & Lighting -->
        <div class="section-card">
          <div class="section-title-row">
            <span class="section-title">窗外天色與燈光</span>
          </div>
          <div class="segmented-grid">
            <button
              v-for="opt in timeOptions"
              :key="opt.value"
              type="button"
              class="seg-btn"
              :class="{ 'is-active': timeOfDay === opt.value }"
              @click="timeOfDay = opt.value"
            >
              {{ opt.icon }} {{ opt.label }}
            </button>
          </div>
          <label class="toggle-row">
            <span>開啟檯燈與立燈</span>
            <input v-model="lampOn" type="checkbox">
          </label>
        </div>

        <!-- Camera & Movement -->
        <div class="section-card">
          <div class="section-title-row">
            <span class="section-title">鏡頭與移動</span>
          </div>
          <div class="segmented-two">
            <button
              type="button"
              class="seg-btn"
              :class="{ 'is-active': cameraMode === 'orbit' }"
              @click="cameraMode = 'orbit'"
            >
              自由視角
            </button>
            <button
              type="button"
              class="seg-btn"
              :class="{ 'is-active': cameraMode === 'follow' }"
              @click="cameraMode = 'follow'"
            >
              跟隨 Muse
            </button>
          </div>
          <div class="slider-row">
            <span class="slider-label">移動速度</span>
            <input v-model.number="moveSpeed" type="range" min="1.2" max="4.2" step="0.1" class="range-input">
            <span class="slider-val tabular">{{ moveSpeed.toFixed(1) }}</span>
          </div>
          <label class="toggle-row">
            <span>顯示碰撞與互動錨點</span>
            <input v-model="showCollisionDebug" type="checkbox">
          </label>
        </div>

        <!-- Polyfork Attribution -->
        <div class="credit-note">
          房間家具素材採用
          <a href="https://github.com/lucas-martinic/polyfork-catalog" target="_blank" rel="noopener noreferrer">
            Polyfork Catalog
          </a>
          開源低面數 3D 模型（CC BY 4.0，Open Plan / Office / School 套件）。
        </div>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import type { CameraMode, NearbySpot, TimeOfDay } from '~/components/MuseRoomScene.vue'
import type { InteractableSummary } from '~/interaction'

const roomRef = ref<{
  triggerEmote: (name: string) => void
  wakeUpOrStand: () => void
  triggerJump: () => void
  resetMusePosition: () => void
  resetCamera: () => void
  triggerNearbySpot: () => void
  triggerInteractable: (key: string) => void
} | null>(null)

const panelOpen = ref(true)
const timeOfDay = ref<TimeOfDay>('day')
const cameraMode = ref<CameraMode>('orbit')
const moveSpeed = ref(2.35)
const lampOn = ref(false)
const showCollisionDebug = ref(false)

const currentState = ref('Idle')
const musePos = ref({ x: 0, z: 0.55 })
const nearbySpot = ref<NearbySpot | null>(null)
const availableClips = ref<string[]>([])
const interactables = ref<InteractableSummary[]>([])
const activeInteraction = ref<InteractableSummary | null>(null)

const STATE_LABELS: Record<string, string> = {
  Idle: '發呆中',
  Walk: '散步中',
  Run: '小跑步',
  Jump: '跳躍中',
  Sleep: '睡覺中',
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
  Head_Tilt: '歪頭想'
}

const currentStateLabel = computed(() => STATE_LABELS[currentState.value] ?? currentState.value)

const emotes = [
  { clip: 'Wave', label: '揮手', icon: '👋' },
  { clip: 'Happy', label: '開心', icon: '✨' },
  { clip: 'Stretch', label: '伸懶腰', icon: '🌿' },
  { clip: 'Sit_Down', label: '坐下', icon: '🪑' },
  { clip: 'Sleep', label: '睡覺', icon: '🌙' },
  { clip: 'Curious', label: '好奇', icon: '👀' },
  { clip: 'Shy', label: '害羞', icon: '🌸' },
  { clip: 'Nod', label: '點頭', icon: '🙂' },
  { clip: 'Bounce', label: '彈跳', icon: '🫧' }
]

const timeOptions: { value: TimeOfDay, label: string, icon: string }[] = [
  { value: 'morning', label: '清晨', icon: '🌅' },
  { value: 'day', label: '白天', icon: '☀️' },
  { value: 'sunset', label: '黃昏', icon: '🌇' },
  { value: 'night', label: '夜晚', icon: '🌙' }
]

function onStateChange(state: string) {
  currentState.value = state
}

function onPositionChange(pos: { x: number, z: number }) {
  musePos.value = pos
}

function onNearbyChange(spot: NearbySpot | null) {
  nearbySpot.value = spot
}

function onClipsReady(names: string[]) {
  availableClips.value = names
}

function onInteractablesChange(items: InteractableSummary[]) {
  interactables.value = items
}

function onActiveInteractionChange(active: InteractableSummary | null) {
  activeInteraction.value = active
}

function triggerEmote(clip: string) {
  roomRef.value?.triggerEmote(clip)
}

useHead({
  title: 'Muse 的小房間 — Muse Room'
})
</script>

<style scoped>
.room-shell {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  height: calc(100vh - var(--header-height));
  min-height: 580px;
  overflow: hidden;
}

.room-shell.is-panel-collapsed {
  grid-template-columns: minmax(0, 1fr);
}

.stage-pane {
  position: relative;
  min-width: 0;
  height: 100%;
  background: #f2ece2;
}

.room-fallback {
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

.control-pane {
  height: 100%;
  overflow-y: auto;
  background: var(--bg-elevated);
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
}

.panel-header {
  padding: 18px 16px 14px;
  border-bottom: 1px solid var(--border);
}

.panel-eyebrow {
  display: block;
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--accent);
  margin-bottom: 2px;
}

.panel-header h1 {
  font-size: 1.08rem;
  letter-spacing: -0.02em;
  margin-bottom: 6px;
}

.panel-desc {
  font-size: 0.8rem;
  color: var(--text-muted);
  line-height: 1.5;
}

.panel-body {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.section-card {
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.section-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.section-title {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--text);
}

.state-chip {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--accent-hover);
  background: var(--accent-soft);
  padding: 2px 9px;
  border-radius: 999px;
}

.coords-row {
  display: flex;
  gap: 14px;
  font-size: 0.78rem;
  color: var(--text-muted);
}

.tabular {
  font-variant-numeric: tabular-nums;
}

.quick-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.mini-btn {
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: var(--bg-elevated);
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text);
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.mini-btn:hover {
  background: var(--bg-subtle);
}

.emote-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.interactable-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.interactable-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 9px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--text);
  cursor: pointer;
  text-align: left;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.interactable-btn:hover {
  border-color: var(--accent);
  background: #fff;
}

.interactable-btn.is-active {
  border-color: #6c7bc9;
  background: #eef0fb;
  color: #46539e;
}

.interactable-btn.is-approaching {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-hover);
}

.interactable-icon {
  font-size: 0.95rem;
  line-height: 1;
  flex-shrink: 0;
}

.interactable-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.emote-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 8px 4px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--text);
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.emote-btn:hover:not(:disabled) {
  border-color: var(--accent);
  background: #fff;
}

.emote-btn.is-active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-hover);
}

.emote-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.emote-icon {
  font-size: 1rem;
  line-height: 1.2;
}

.stand-btn {
  width: 100%;
  padding: 8px 12px;
  border-radius: 8px;
  border: none;
  background: var(--accent);
  color: #fff;
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
}

.stand-btn:hover {
  background: var(--accent-hover);
}

.segmented-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.segmented-two {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.seg-btn {
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text-muted);
  cursor: pointer;
  transition: all 0.15s ease;
}

.seg-btn:hover {
  color: var(--text);
}

.seg-btn.is-active {
  background: var(--text);
  border-color: var(--text);
  color: #fffdf9;
}

.toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.8rem;
  color: var(--text-muted);
  cursor: pointer;
}

.toggle-row input {
  accent-color: var(--accent);
  width: 16px;
  height: 16px;
  cursor: pointer;
}

.slider-row {
  display: grid;
  grid-template-columns: auto 1fr 30px;
  align-items: center;
  gap: 8px;
}

.slider-label {
  font-size: 0.78rem;
  color: var(--text-muted);
}

.slider-val {
  font-size: 0.76rem;
  color: var(--text);
  text-align: right;
}

.range-input {
  width: 100%;
  accent-color: var(--accent);
}

.credit-note {
  font-size: 0.74rem;
  color: var(--text-soft);
  line-height: 1.5;
  padding: 4px 2px 10px;
}

.credit-note a {
  color: var(--accent-hover);
  text-decoration: underline;
  text-underline-offset: 2px;
}

@media (max-width: 900px) {
  .room-shell {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(420px, 60vh) auto;
    height: auto;
    min-height: calc(100vh - var(--header-height));
  }

  .control-pane {
    border-left: none;
    border-top: 1px solid var(--border);
  }
}
</style>
