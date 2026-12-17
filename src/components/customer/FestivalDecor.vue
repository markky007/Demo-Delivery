<template>
  <div v-if="theme === 'christmas'" class="festival-decor" aria-hidden="true">
    <!-- String lights under the header -->
    <div class="xmas-lights">
      <span v-for="n in 14" :key="n" class="xmas-bulb" :class="`xmas-bulb--${n % 4}`"></span>
    </div>

    <!-- Gently falling snow -->
    <div class="xmas-snow">
      <span
        v-for="(flake, i) in flakes"
        :key="i"
        class="xmas-flake"
        :style="{
          left: flake.left + '%',
          width: flake.size + 'px',
          height: flake.size + 'px',
          animationDuration: flake.duration + 's',
          animationDelay: '-' + flake.delay + 's',
          '--drift': flake.drift + 'px',
        }"
      ></span>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * Decorative festival overlay for the customer UI (lights + snow).
 * Purely visual: pointer-events none, hidden when the user prefers reduced motion.
 */
defineProps<{ theme: string | null }>();

// Fixed, deterministic set (16 flakes) so rendering is stable and cheap on phones.
const flakes = Array.from({ length: 16 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 3 + ((i * 5) % 4),
  duration: 11 + ((i * 7) % 9),
  delay: (i * 3) % 14,
  drift: (i % 2 === 0 ? 1 : -1) * (12 + ((i * 11) % 28)),
}));
</script>

<style scoped>
.festival-decor {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 90; /* below the floating cart bar (100) and dialogs */
  overflow: hidden;
}

/* ─── String lights ───────────────────────────────────────────── */
.xmas-lights {
  position: absolute;
  top: 44px; /* directly under the 44px customer header */
  left: 0;
  right: 0;
  height: 14px;
  display: flex;
  justify-content: space-around;
  padding: 0 6px;
}

.xmas-lights::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: #3b5d3a;
  opacity: 0.55;
}

.xmas-bulb {
  position: relative;
  top: 1px;
  width: 7px;
  height: 10px;
  border-radius: 50% 50% 55% 55%;
  background: var(--bulb, #c62828);
  box-shadow: 0 0 8px 1px var(--bulb, #c62828);
  animation: xmas-twinkle 2.4s ease-in-out infinite;
}

.xmas-bulb--0 {
  --bulb: #c62828;
}
.xmas-bulb--1 {
  --bulb: #2e7d32;
  animation-delay: -0.6s;
}
.xmas-bulb--2 {
  --bulb: #f2b705;
  animation-delay: -1.2s;
}
.xmas-bulb--3 {
  --bulb: #ffffff;
  animation-delay: -1.8s;
}

@keyframes xmas-twinkle {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.35;
  }
}

/* ─── Snow ────────────────────────────────────────────────────── */
.xmas-flake {
  position: absolute;
  top: -12px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow:
    0 0 3px rgba(120, 144, 156, 0.55),
    0 0 0 0.5px rgba(120, 144, 156, 0.35);
  opacity: 0.85;
  animation-name: xmas-fall;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
  will-change: transform;
}

@keyframes xmas-fall {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(var(--drift), 108vh, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .xmas-snow {
    display: none;
  }
  .xmas-bulb {
    animation: none;
  }
}
</style>
