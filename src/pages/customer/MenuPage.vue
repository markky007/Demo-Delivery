<template>
  <q-page class="menu-page">
    <!-- Loading skeleton -->
    <div v-if="menuStore.isLoading" class="q-pa-md">
      <LoadingSkeleton type="menu" :count="6" />
    </div>

    <template v-else>
      <!-- Hero Section: Random Menu Minigame -->
      <RandomMenuGame v-if="!isSearching" />

      <!-- Sticky Category Pills + Search -->
      <div class="category-tabs-wrapper">
        <div class="category-pills-container">
          <button
            v-for="cat in menuStore.activeCategories"
            :key="cat.id"
            class="category-pill"
            :class="{
              'category-pill--active': !isSearching && activeCategory === cat.id,
            }"
            @click="selectCategory(cat.id)"
          >
            <span class="category-emoji q-mr-xs">{{ getCategoryIcon(cat.name) }}</span>
            <span>{{ cat.name }}</span>
          </button>
        </div>

        <!-- Search Bar -->
        <div class="search-bar-wrapper">
          <div class="search-input-container">
            <q-icon name="search" size="18px" class="search-icon" />
            <input
              v-model="searchInput"
              type="text"
              class="search-input"
              placeholder="ค้นหาเมนูอาหาร..."
              @input="onSearchInput"
            />
            <button
              v-if="searchInput"
              class="search-clear-btn"
              @click="clearSearch"
              aria-label="ล้างการค้นหา"
            >
              <q-icon name="close" size="16px" />
            </button>
          </div>
          <div v-if="isSearching" class="search-result-meta">
            พบ <strong>{{ currentItems.length }}</strong> เมนูที่ตรงกับ "{{ searchQuery }}"
          </div>
        </div>
      </div>

      <!-- Menu Items Grid -->
      <div class="menu-items-container q-pa-md">
        <!-- Empty State: search -->
        <EmptyState
          v-if="isSearching && currentItems.length === 0"
          icon="search_off"
          title="ไม่พบเมนูที่ค้นหา"
          :description="`ไม่พบเมนูที่ตรงกับ '${searchQuery}' ลองเปลี่ยนคำค้นหาดู`"
        />

        <!-- Empty State: category -->
        <EmptyState
          v-else-if="!isSearching && currentItems.length === 0"
          icon="restaurant_menu"
          title="ยังไม่มีเมนูในหมวดหมู่นี้"
          description="กรุณาเลือกดูเมนูจากหมวดหมู่อื่นๆ ด้านบน"
        />

        <!-- Menu Grid -->
        <div v-else class="menu-grid">
          <div
            v-for="item in currentItems"
            :key="item.id"
            class="menu-item-card"
            :class="{
              'menu-item-card--sold-out': !item.is_available,
              'menu-item-card--in-cart': getItemCartCount(item.id) > 0,
            }"
            @click="openItem(item)"
          >
            <!-- Food Image -->
            <div class="menu-item-image-wrapper">
              <img
                v-if="item.image_url"
                v-near-image="menuThumbnailUrl(item)"
                :alt="item.name"
                loading="lazy"
                decoding="async"
                class="menu-item-img"
              />
              <div v-else class="menu-item-placeholder">
                <q-icon name="restaurant" size="36px" color="grey-4" />
              </div>

              <!-- In-Cart Quantity Badge -->
              <div v-if="getItemCartCount(item.id) > 0" class="in-cart-badge animate-spring-pop">
                <q-icon name="shopping_bag" size="12px" class="q-mr-xs" />
                <span>{{ getItemCartCount(item.id) }}</span>
              </div>

              <!-- Sold out soft badge -->
              <div v-if="!item.is_available" class="sold-out-overlay">
                <span class="sold-out-tag">หมดชั่วคราว</span>
              </div>
            </div>

            <!-- Food Info -->
            <div class="menu-item-body">
              <div class="menu-item-name">{{ item.name }}</div>
              <div v-if="item.description" class="menu-item-desc">
                {{ item.description }}
              </div>

              <div class="row items-center justify-between q-mt-sm">
                <div class="menu-item-price">{{ formatPrice(item.base_price) }}</div>
                <div
                  class="add-mini-btn"
                  :class="{
                    'add-mini-btn--disabled': !item.is_available,
                    'add-mini-btn--active': getItemCartCount(item.id) > 0,
                  }"
                >
                  <q-icon
                    :name="
                      !item.is_available ? 'block' : getItemCartCount(item.id) > 0 ? 'check' : 'add'
                    "
                    size="15px"
                  />
                  <span class="q-ml-xs">{{
                    !item.is_available
                      ? 'หมด'
                      : getItemCartCount(item.id) > 0
                        ? 'เลือกแล้ว'
                        : 'เพิ่ม'
                  }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>
    <!-- Food Customization Bottom Sheet Modal (Delivery App Style) -->
    <ProductDetailModal v-model="showProductDetailModal" :item-id="selectedItemId" />
  </q-page>
</template>

<script setup lang="ts">
import { menuThumbnailUrl } from 'src/utils/menuImage';
import type { Directive } from 'vue';
import { ref, computed, onMounted, watch, onUnmounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useMenuStore } from 'src/stores/menuStore';
import { useCartStore } from 'src/stores/cartStore';
import { useSessionStore } from 'src/stores/sessionStore';
import { formatPrice } from 'src/utils/formatters';
import EmptyState from 'src/components/EmptyState.vue';
import LoadingSkeleton from 'src/components/LoadingSkeleton.vue';
import RandomMenuGame from 'src/components/RandomMenuGame.vue';
import ProductDetailModal from 'src/components/customer/ProductDetailModal.vue';
import type { MenuItem } from 'src/types/database';

const imageObservers = new WeakMap<HTMLImageElement, IntersectionObserver>();
const vNearImage: Directive<HTMLImageElement, string | null> = {
  mounted(el, binding) {
    if (!binding.value) return;
    el.dataset.nearSrc = binding.value;
    if (!('IntersectionObserver' in window)) {
      el.src = binding.value;
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        if (el.dataset.nearSrc) el.src = el.dataset.nearSrc;
        observer.disconnect();
        imageObservers.delete(el);
      },
      { rootMargin: '300px' },
    );
    imageObservers.set(el, observer);
    observer.observe(el);
  },
  updated(el, binding) {
    if (binding.value === binding.oldValue) return;
    if (binding.value) el.dataset.nearSrc = binding.value;
    if (el.hasAttribute('src') && binding.value) el.src = binding.value;
  },
  unmounted(el) {
    imageObservers.get(el)?.disconnect();
    imageObservers.delete(el);
  },
};
const router = useRouter();
const route = useRoute();
const menuStore = useMenuStore();
const cartStore = useCartStore();
const sessionStore = useSessionStore();

const activeCategory = ref('');
const searchInput = ref('');
const searchQuery = ref('');
const showProductDetailModal = ref(false);
const selectedItemId = ref<string | null>(null);
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

const isSearching = computed(() => searchQuery.value.trim().length > 0);

function getItemCartCount(itemId: string): number {
  return cartStore.items
    .filter((i) => i.menu_item_id === itemId)
    .reduce((sum, i) => sum + i.quantity, 0);
}

function getCategoryIcon(catName: string): string {
  const name = catName.toLowerCase();
  if (name.includes('พริกแกง') || name.includes('เครื่องแกง')) return '🍳';
  if (name.includes('ต้ม') || name.includes('ซุป') || name.includes('แกง')) return '🍲';
  if (name.includes('ทอด') || name.includes('ไก่')) return '🍗';
  if (name.includes('ยำ') || name.includes('ส้มตำ') || name.includes('สลัด')) return '🥗';
  if (name.includes('ผัด') || name.includes('กะเพรา')) return '🍳';
  if (
    name.includes('เส้น') ||
    name.includes('ก๋วยเตี๋ยว') ||
    name.includes('บะหมี่') ||
    name.includes('สปาเก็ตตี้')
  )
    return '🍜';
  if (name.includes('ข้าว') || name.includes('อาหารจานเดียว')) return '🍚';
  if (
    name.includes('น้ำ') ||
    name.includes('เครื่องดื่ม') ||
    name.includes('ชา') ||
    name.includes('กาแฟ')
  )
    return '🧋';
  if (
    name.includes('หวาน') ||
    name.includes('ขนม') ||
    name.includes('ไอศกรีม') ||
    name.includes('ของหวาน')
  )
    return '🍰';
  if (name.includes('ทานเล่น') || name.includes('ของว่าง') || name.includes('ออร์เดิร์ฟ'))
    return '🥟';
  if (name.includes('ย่าง') || name.includes('ปิ้ง') || name.includes('สเต๊ก')) return '🥩';
  if (
    name.includes('ซีฟู้ด') ||
    name.includes('ทะเล') ||
    name.includes('กุ้ง') ||
    name.includes('ปลา')
  )
    return '🦐';
  if (name.includes('แนะนำ') || name.includes('เด็ด') || name.includes('พิเศษ')) return '⭐';
  return '🍽️';
}

onMounted(async () => {
  if (!sessionStore.hasSession) {
    const publicToken = route.params.publicToken as string;
    void router.replace(`/t/${publicToken}`);
    return;
  }

  await menuStore.loadMenu();

  if (menuStore.activeCategories.length > 0 && !activeCategory.value) {
    activeCategory.value = menuStore.activeCategories[0]?.id ?? '';
  }
});

onUnmounted(() => {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
});

watch(
  () => menuStore.activeCategories,
  (cats) => {
    if (cats.length > 0 && !activeCategory.value) {
      activeCategory.value = cats[0]?.id ?? '';
    }
  },
);

// Search across all categories with debounce
function onSearchInput() {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(() => {
    searchQuery.value = searchInput.value.trim();
  }, 300);
}

function clearSearch() {
  searchInput.value = '';
  searchQuery.value = '';
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
}

function selectCategory(catId: string) {
  activeCategory.value = catId;
  // Clear search when switching categories
  clearSearch();
}

const currentItems = computed(() => {
  if (isSearching.value) {
    // Search across all active items regardless of category
    const query = searchQuery.value.toLowerCase();
    return menuStore.activeItems.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        (item.description && item.description.toLowerCase().includes(query)),
    );
  }
  return activeCategory.value ? menuStore.itemsByCategory(activeCategory.value) : [];
});

function openItem(item: MenuItem) {
  selectedItemId.value = item.id;
  showProductDetailModal.value = true;
}
</script>

<style scoped>
.menu-page {
  background: var(--color-background);
  min-height: 100vh;
}

/* Category Pills + Search Sticky Header */
.category-tabs-wrapper {
  position: sticky;
  top: 44px;
  z-index: 20;
  background: rgba(255, 255, 255, 0.85);
  backdrop-filter: saturate(180%) blur(20px);
  -webkit-backdrop-filter: saturate(180%) blur(20px);
  border-bottom: 1px solid var(--color-hairline);
  padding: 10px 14px;
}

.category-pills-container {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  scrollbar-width: none;
  -ms-overflow-style: none;
  padding-bottom: 2px;
}

.category-pills-container::-webkit-scrollbar {
  display: none;
}

.category-emoji {
  font-size: 1rem;
  line-height: 1;
}

.category-pill {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--color-hairline);
  background: var(--color-surface-footer);
  color: var(--color-text-secondary);
  padding: 6px 14px;
  border-radius: var(--radius-pill);
  font-family: var(--app-font-family);
  font-size: 0.84rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.category-pill:hover {
  background: var(--color-surface-alt);
  color: var(--color-text-primary);
}

.category-pill:active {
  transform: scale(0.96);
}

.category-pill--active {
  background: var(--color-ink) !important;
  color: #ffffff !important;
  border-color: var(--color-ink) !important;
  font-weight: 600;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.16);
}

/* Search Bar */
.search-bar-wrapper {
  margin-top: 8px;
}

.search-input-container {
  position: relative;
  display: flex;
  align-items: center;
  background: var(--color-surface-footer);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-pill);
  padding: 0 14px;
  height: 38px;
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease,
    box-shadow 0.2s ease;
}

.search-input-container:focus-within {
  background: #ffffff;
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-tint);
}

.search-icon {
  color: var(--color-text-muted);
  flex-shrink: 0;
  margin-right: 8px;
}

.search-input {
  flex: 1;
  border: none;
  outline: none;
  background: transparent;
  font-family: var(--app-font-family);
  font-size: 0.88rem;
  color: var(--color-text-primary);
  padding: 0;
  min-width: 0;
}

.search-input::placeholder {
  color: var(--color-text-muted);
}

.search-clear-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  background: var(--color-surface-alt);
  border-radius: 50%;
  cursor: pointer;
  color: var(--color-text-secondary);
  flex-shrink: 0;
  margin-left: 4px;
  transition: background 0.15s ease;
}

.search-clear-btn:hover {
  background: var(--color-hairline);
}

.search-result-meta {
  font-size: 0.78rem;
  color: var(--color-text-secondary);
  margin-top: 6px;
  padding: 0 4px;
}

/* Menu Items */
.menu-items-container {
  padding-bottom: 100px;
}

.menu-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 14px;
}

@media (min-width: 600px) {
  .menu-grid {
    grid-template-columns: repeat(3, 1fr);
    gap: 16px;
  }
}

.menu-item-card {
  background: #ffffff;
  border-radius: var(--radius-xl);
  border: 1px solid var(--color-border);
  overflow: hidden;
  cursor: pointer;
  transition:
    transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1),
    box-shadow 0.2s ease,
    border-color 0.2s ease;
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  position: relative;
}

.menu-item-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-card-hover);
}

.menu-item-card:active {
  transform: scale(0.98);
}

.menu-item-card--in-cart {
  border-color: var(--color-primary);
  box-shadow: 0 4px 16px rgba(var(--color-primary-rgb), 0.15);
}

.menu-item-card--sold-out {
  opacity: 0.72;
}

.menu-item-image-wrapper {
  position: relative;
  width: 100%;
  padding-top: 75%;
  background: var(--color-surface-subtle);
  overflow: hidden;
}

.menu-item-img {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.35s ease;
}

.menu-item-card:hover .menu-item-img {
  transform: scale(1.05);
}

.menu-item-placeholder {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* In-Cart Floating Badge */
.in-cart-badge {
  position: absolute;
  top: 8px;
  right: 8px;
  background: var(--color-primary);
  color: #ffffff;
  font-size: 0.75rem;
  font-weight: 800;
  padding: 3px 8px;
  border-radius: var(--radius-pill);
  display: flex;
  align-items: center;
  box-shadow: 0 3px 10px rgba(var(--color-primary-rgb), 0.35);
  border: 1.5px solid #ffffff;
  z-index: 2;
  font-variant-numeric: tabular-nums;
}

.sold-out-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(29, 29, 31, 0.4);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 3;
}

.sold-out-tag {
  background: #ffffff;
  color: var(--color-status-soldout);
  font-size: 0.75rem;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
}

.menu-item-body {
  padding: 12px 14px 14px;
  display: flex;
  flex-direction: column;
  flex: 1;
}

.menu-item-name {
  font-weight: 600;
  font-size: 0.95rem;
  color: var(--color-text-primary);
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.menu-item-desc {
  font-size: 0.78rem;
  color: var(--color-text-muted);
  margin-top: 4px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.4;
  flex: 1;
}

.menu-item-price {
  font-weight: 800;
  font-size: 1.05rem;
  color: var(--color-text-primary);
  font-variant-numeric: tabular-nums;
}

.add-mini-btn {
  display: inline-flex;
  align-items: center;
  background: var(--color-surface-alt);
  color: var(--color-text-primary);
  padding: 4px 12px;
  border-radius: var(--radius-pill);
  font-size: 0.78rem;
  font-weight: 600;
  transition: all 0.2s ease;
}

.add-mini-btn--active {
  background: var(--color-primary);
  color: #ffffff;
  box-shadow: 0 2px 8px rgba(var(--color-primary-rgb), 0.28);
}

.add-mini-btn--disabled {
  background: var(--color-surface-footer);
  color: var(--color-text-muted);
}
</style>
