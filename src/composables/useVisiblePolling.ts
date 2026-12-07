import { onMounted, onUnmounted } from 'vue';

/**
 * Poll `task` every `intervalMs`, but only while the tab is visible and
 * `shouldPoll` is true. Refreshes immediately when the tab becomes visible again.
 * Cuts idle API traffic (egress / requests) from background tabs.
 */
export function useVisiblePolling(
  task: () => void | Promise<void>,
  intervalMs: number,
  shouldPoll: () => boolean = () => true,
) {
  let timer: ReturnType<typeof setInterval> | null = null;

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function tick() {
    if (document.hidden || !shouldPoll()) return;
    void task();
  }

  function start() {
    stop();
    timer = setInterval(tick, intervalMs);
  }

  function onVisibilityChange() {
    if (document.hidden) {
      stop();
    } else {
      tick();
      start();
    }
  }

  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (!document.hidden) start();
  });

  onUnmounted(() => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    stop();
  });
}
