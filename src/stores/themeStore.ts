/**
 * Pinia store for the customer festival theme (e.g. Christmas).
 * Default is ON; the owner can turn it off from the back office.
 */
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { fetchCustomerTheme } from 'src/services/restaurantService';

const CACHE_KEY = 'customer_festival_theme';
const DEFAULT_THEME = 'christmas';

function readCache(): { enabled: boolean; theme: string } | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { enabled?: unknown; theme?: unknown };
    return {
      enabled: parsed.enabled !== false,
      theme: typeof parsed.theme === 'string' && parsed.theme ? parsed.theme : DEFAULT_THEME,
    };
  } catch {
    return null;
  }
}

function writeCache(value: { enabled: boolean; theme: string }) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(value));
  } catch {
    // storage unavailable — ignore
  }
}

export const useThemeStore = defineStore('theme', () => {
  const cached = readCache();
  const enabled = ref(cached?.enabled ?? true);
  const theme = ref(cached?.theme ?? DEFAULT_THEME);
  const isLoaded = ref(false);

  /** Theme key to apply, or null when the owner turned it off. */
  const activeTheme = computed(() => (enabled.value ? theme.value : null));

  /** Refresh from the server. On failure keep cached/default values (default = ON). */
  async function load() {
    try {
      const result = await fetchCustomerTheme();
      if (result) {
        enabled.value = result.enabled;
        theme.value = result.theme;
        writeCache(result);
      }
    } catch (err) {
      console.error('Failed to load festival theme:', err);
    } finally {
      isLoaded.value = true;
    }
  }

  return { enabled, theme, isLoaded, activeTheme, load };
});
