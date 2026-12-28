<template>
  <div class="home-page">
    <section class="hero">
      <div class="container hero-grid">
        <div class="hero-copy">
          <span class="eyebrow">3D Model &amp; Motion Sandbox</span>
          <h1>歡迎來到 <span>Muse Room</span></h1>
          <p class="hero-desc">
            這是一個以 Nuxt 4 與 Three.js 打造的 3D 角色展示與測試空間。你可以直接點擊上方的
            <strong>Muse</strong> 頁籤，或使用下方按鈕進入互動攝影棚，自由旋轉視角並測試
            <code>Cream_Plush_v2.glb</code> 的所有動作模組。
          </p>

          <div class="hero-actions">
            <NuxtLink to="/room" class="btn btn-primary">
              進入 Muse 的房間
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </NuxtLink>
            <NuxtLink to="/muse" class="btn btn-secondary">Muse 檢視台</NuxtLink>
          </div>

          <dl class="hero-stats">
            <div>
              <dt>預設模型</dt>
              <dd>Cream Plush</dd>
            </div>
            <div>
              <dt>動作模組</dt>
              <dd>19 組 Clips</dd>
            </div>
            <div>
              <dt>骨架關節</dt>
              <dd>13 Joints</dd>
            </div>
          </dl>
        </div>

        <div class="hero-card">
          <div class="model-card-header">
            <span class="status-pill">
              <span class="status-dot" />
              Ready to Inspect
            </span>
            <span class="format-tag">.GLB / glTF 2.0</span>
          </div>

          <div class="model-visual" aria-hidden="true">
            <div class="visual-ring" />
            <div class="plush-orb">
              <div class="plush-face">
                <span class="eye eye-l" />
                <span class="eye eye-r" />
                <span class="smile" />
              </div>
            </div>
          </div>

          <div class="model-meta">
            <h3>Cream_Plush_v2.glb</h3>
            <p>支援 <code>KHR_materials_sheen</code> 毛絨質感與完整骨架動畫。</p>
            <div class="clip-preview-list">
              <span v-for="clip in featuredClips" :key="clip" class="clip-chip">
                {{ clip }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section id="features" class="features">
      <div class="container">
        <div class="section-head">
          <h2>為角色動畫測試設計的工作環境</h2>
          <p>快速確認模型材質、骨架連動與動作銜接是否流暢。</p>
        </div>

        <div class="feature-grid">
          <article class="feature-card">
            <div class="feature-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                <line x1="12" y1="22.08" x2="12" y2="12" />
              </svg>
            </div>
            <h3>Three.js 柔和攝影棚</h3>
            <p>內建環境貼圖（PMREM）、ACES 色調映射與柔影地板，完整呈現毛絨材質的微光與細節。</p>
          </article>

          <article class="feature-card">
            <div class="feature-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
            </div>
            <h3>動作模組與時間軸控制</h3>
            <p>一鍵切換 10 組內建動作，調整播放速度、淡入淡出時間、循環模式與拖曳時間軸進度。</p>
          </article>

          <article class="feature-card">
            <div class="feature-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 3v18" />
                <path d="m8 7 4-4 4 4" />
                <path d="m8 17 4 4 4-4" />
                <path d="M3 12h18" />
              </svg>
            </div>
            <h3>骨架除錯與狀態銜接</h3>
            <p>提供連續動作測試（如坐下 → 坐姿待機）、骨架與線框開關，也能隨時上傳其他 .glb 檔案預覽。</p>
          </article>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
const featuredClips = ['Idle', 'Blink', 'Wave', 'Jump', 'Head_Tilt', 'Nod', 'Raise_Hand', 'Sit_Down', 'Sit_Idle', 'Stand_Up']
</script>

<style scoped>
.home-page {
  padding-bottom: 72px;
}

.hero {
  padding: 64px 0 56px;
}

.hero-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 48px;
  align-items: center;
}

.eyebrow {
  display: inline-block;
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-hover);
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  margin-bottom: 18px;
}

.hero-copy h1 {
  font-size: clamp(2.2rem, 4.2vw, 3.35rem);
  line-height: 1.14;
  letter-spacing: -0.03em;
  font-weight: 700;
  margin-bottom: 18px;
}

.hero-copy h1 span {
  color: var(--accent);
}

.hero-desc {
  font-size: 1.04rem;
  color: var(--text-muted);
  max-width: 54ch;
  margin-bottom: 28px;
}

.hero-desc code {
  font-size: 0.88em;
  padding: 2px 6px;
  border-radius: 6px;
  background: var(--bg-subtle);
  color: var(--text);
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 36px;
}

.hero-stats {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 32px;
  padding-top: 24px;
  border-top: 1px solid var(--border);
}

.hero-stats dt {
  font-size: 0.78rem;
  color: var(--text-soft);
  margin-bottom: 2px;
}

.hero-stats dd {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
  color: var(--text);
}

.hero-card {
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: 24px;
  box-shadow: var(--shadow-lg);
}

.model-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--success);
  background: #eaf5ef;
  padding: 4px 10px;
  border-radius: 999px;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--success);
}

.format-tag {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--text-soft);
}

.model-visual {
  position: relative;
  height: 220px;
  border-radius: var(--radius-md);
  background: radial-gradient(circle at 50% 42%, #fffaf2 0%, #ede3d5 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  margin-bottom: 20px;
}

.visual-ring {
  position: absolute;
  width: 170px;
  height: 170px;
  border-radius: 50%;
  border: 1px dashed rgba(217, 123, 89, 0.35);
}

.plush-orb {
  position: relative;
  width: 126px;
  height: 136px;
  border-radius: 54% 54% 48% 48%;
  background: linear-gradient(155deg, #fffcf7 0%, #efe5d8 100%);
  box-shadow:
    inset 0 -10px 22px rgba(177, 146, 120, 0.16),
    0 18px 28px rgba(87, 66, 48, 0.14);
  display: flex;
  align-items: center;
  justify-content: center;
  animation: float 3.8s ease-in-out infinite;
}

.plush-face {
  width: 82px;
  height: 62px;
  border-radius: 46%;
  background: linear-gradient(160deg, #fce2ce 0%, #f3c8ac 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}

.eye {
  position: absolute;
  top: 22px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #241d19;
}

.eye::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #fff;
}

.eye-l {
  left: 20px;
}

.eye-r {
  right: 20px;
}

.smile {
  position: absolute;
  bottom: 15px;
  width: 18px;
  height: 9px;
  border-bottom: 2.4px solid #4a3529;
  border-radius: 0 0 999px 999px;
}

@keyframes float {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-7px);
  }
}

.model-meta h3 {
  font-size: 1.05rem;
  font-weight: 700;
  margin-bottom: 6px;
}

.model-meta p {
  font-size: 0.88rem;
  color: var(--text-muted);
  margin-bottom: 14px;
}

.model-meta code {
  font-size: 0.84em;
  background: var(--bg-subtle);
  padding: 1px 5px;
  border-radius: 5px;
}

.clip-preview-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.clip-chip {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--text-muted);
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 3px 10px;
}

.features {
  padding-top: 24px;
}

.section-head {
  margin-bottom: 28px;
}

.section-head h2 {
  font-size: 1.6rem;
  letter-spacing: -0.02em;
  margin-bottom: 6px;
}

.section-head p {
  color: var(--text-muted);
  font-size: 0.96rem;
}

.feature-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
}

.feature-card {
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 24px;
  box-shadow: var(--shadow-sm);
}

.feature-icon {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: var(--accent-soft);
  color: var(--accent-hover);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 14px;
}

.feature-card h3 {
  font-size: 1.02rem;
  margin-bottom: 8px;
}

.feature-card p {
  font-size: 0.9rem;
  color: var(--text-muted);
}

@media (max-width: 960px) {
  .hero {
    padding: 40px 0 36px;
  }

  .hero-grid {
    grid-template-columns: 1fr;
    gap: 32px;
  }

  .feature-grid {
    grid-template-columns: 1fr;
  }
}
</style>
