<template>
  <div class="site-shell">
    <header class="site-header">
      <div class="header-inner">
        <NuxtLink to="/" class="brand" aria-label="Muse Room 首頁">
          <span class="brand-dot" aria-hidden="true" />
          <span class="brand-text">Muse Room</span>
        </NuxtLink>

        <nav class="nav-tabs" aria-label="主選單">
          <NuxtLink to="/" class="nav-tab" exact-active-class="is-active">
            首頁
          </NuxtLink>
          <NuxtLink to="/muse" class="nav-tab" active-class="is-active">
            Muse
            <span class="nav-badge">3D</span>
          </NuxtLink>
          <NuxtLink to="/room" class="nav-tab" active-class="is-active">
            房間
          </NuxtLink>
        </nav>
      </div>
    </header>

    <main class="site-main">
      <slot />
    </main>

    <footer v-if="!isMusePage" class="site-footer">
      <div class="container footer-inner">
        <span>Muse Room · Nuxt 4 &amp; Three.js</span>
        <span class="footer-note">Cream Plush 3D 動作測試環境</span>
      </div>
    </footer>
  </div>
</template>

<script setup lang="ts">
const route = useRoute()
const isMusePage = computed(() => route.path.startsWith('/muse') || route.path.startsWith('/room'))
</script>

<style scoped>
.site-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.site-header {
  position: sticky;
  top: 0;
  z-index: 40;
  height: var(--header-height);
  background: rgba(255, 253, 249, 0.85);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border);
}

.header-inner {
  height: 100%;
  max-width: 1440px;
  margin: 0 auto;
  padding: 0 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 700;
  font-size: 1.05rem;
  letter-spacing: -0.02em;
}

.brand-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: linear-gradient(135deg, #f0b494 0%, var(--accent) 100%);
  box-shadow: 0 0 0 4px var(--accent-soft);
}

.nav-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  border-radius: 999px;
}

.nav-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 16px;
  border-radius: 999px;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--text-muted);
  transition: color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
}

.nav-tab:hover {
  color: var(--text);
}

.nav-tab.is-active {
  background: var(--bg-elevated);
  color: var(--text);
  box-shadow: var(--shadow-sm);
}

.nav-badge {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-hover);
  letter-spacing: 0.03em;
}

.site-main {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.site-footer {
  border-top: 1px solid var(--border);
  background: var(--bg-elevated);
  padding: 20px 0;
  font-size: 0.85rem;
  color: var(--text-soft);
}

.footer-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

@media (max-width: 640px) {
  .header-inner {
    padding: 0 16px;
  }

  .nav-tab {
    padding: 6px 12px;
    font-size: 0.85rem;
  }
}
</style>
