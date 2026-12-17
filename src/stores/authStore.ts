/**
 * Pinia store for owner authentication state.
 */
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { supabase } from 'src/services/supabase';
import type { User } from '@supabase/supabase-js';

const OWNER_CACHE_PREFIX = 'owner_verified:';

function readOwnerCache(userId: string): boolean {
  try {
    return localStorage.getItem(OWNER_CACHE_PREFIX + userId) === '1';
  } catch {
    return false;
  }
}

function writeOwnerCache(userId: string, value: boolean) {
  try {
    if (value) localStorage.setItem(OWNER_CACHE_PREFIX + userId, '1');
    else localStorage.removeItem(OWNER_CACHE_PREFIX + userId);
  } catch {
    // storage unavailable (private mode / quota) — ignore
  }
}

/**
 * Ask the DB whether the user is an owner.
 * A transient failure (network, token refresh in flight) must NOT log the owner out,
 * so on error we fall back to the last verified result for this user.
 * Only a definitive answer from the server (no error) can revoke access.
 */
async function resolveOwner(userId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data, error } = await supabase.rpc('is_owner');
      if (!error) {
        const result = data === true;
        writeOwnerCache(userId, result);
        return result;
      }
    } catch {
      // fall through to retry / cache
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 500));
  }
  return readOwnerCache(userId);
}

export const useAuthStore = defineStore('auth', () => {
  // ─── State ───────────────────────────────────────────
  const user = ref<User | null>(null);
  const isOwner = ref(false);
  const isLoading = ref(true);
  let authListenerInstalled = false;

  // ─── Getters ─────────────────────────────────────────
  const isAuthenticated = computed(() => !!user.value && isOwner.value);

  // ─── Actions ─────────────────────────────────────────

  function installAuthListener() {
    if (authListenerInstalled) return;
    authListenerInstalled = true;

    supabase.auth.onAuthStateChange((event, session) => {
      // Only an explicit sign-out (or a revoked/invalid refresh token, which
      // Supabase reports as SIGNED_OUT) ends the session.
      if (event === 'SIGNED_OUT' || !session) {
        if (event === 'SIGNED_OUT') {
          user.value = null;
          isOwner.value = false;
        }
        return;
      }

      const previousId = user.value?.id;
      user.value = session.user;

      // Same user (INITIAL_SESSION, TOKEN_REFRESHED, USER_UPDATED, tab refocus…):
      // keep the verified owner state instead of resetting it.
      if (previousId === session.user.id && isOwner.value) return;

      const userId = session.user.id;
      if (previousId !== userId) isOwner.value = readOwnerCache(userId);
      // Defer: calling supabase inside this callback can deadlock.
      setTimeout(() => {
        void resolveOwner(userId).then((result) => {
          if (user.value?.id === userId) isOwner.value = result;
        });
      }, 0);
    });
  }

  async function initialize() {
    isLoading.value = true;
    installAuthListener();
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      user.value = session?.user ?? null;
      isOwner.value = session ? await resolveOwner(session.user.id) : false;
    } catch {
      // Keep whatever we already know; do not drop a persisted session on a hiccup.
      if (!user.value) isOwner.value = false;
    } finally {
      isLoading.value = false;
    }
  }

  async function login(email: string, password: string): Promise<{ error: string | null }> {
    isLoading.value = true;
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        return { error: error.message };
      }
      user.value = data.user;
      const { data: ownerAccess, error: ownerError } = await supabase.rpc('is_owner');
      if (!ownerError) writeOwnerCache(data.user.id, ownerAccess === true);
      if (ownerError || ownerAccess !== true) {
        await supabase.auth.signOut();
        user.value = null;
        isOwner.value = false;
        return { error: 'บัญชีนี้ไม่มีสิทธิ์เข้าหน้าเจ้าของร้าน' };
      }
      isOwner.value = true;
      return { error: null };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed';
      return { error: msg };
    } finally {
      isLoading.value = false;
    }
  }

  async function logout() {
    const userId = user.value?.id;
    if (userId) writeOwnerCache(userId, false);
    await supabase.auth.signOut();
    user.value = null;
    isOwner.value = false;
  }

  return {
    user,
    isOwner,
    isLoading,
    isAuthenticated,
    initialize,
    login,
    logout,
  };
});
