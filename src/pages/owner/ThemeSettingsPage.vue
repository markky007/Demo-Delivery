<template>
  <q-page class="theme-page q-pa-md">
    <div class="theme-container">
      <!-- Header -->
      <div class="row items-center justify-between q-mb-lg">
        <div>
          <h5 class="q-my-none text-weight-bold page-title">ธีมเทศกาลหน้าสั่งอาหาร</h5>
          <p class="text-caption text-grey-7 q-mb-none">
            เปิดหรือปิดธีมตกแต่งตามเทศกาลที่ลูกค้าเห็นเมื่อสแกน QR สั่งอาหาร
            (เริ่มต้นเปิดใช้งานธีมคริสต์มาส)
          </p>
        </div>
        <q-btn
          color="primary"
          unelevated
          no-caps
          rounded
          icon="save"
          label="บันทึกการตั้งค่า"
          :loading="isSaving"
          :disable="isLoading || !restaurant"
          class="save-btn"
          @click="handleSave"
        />
      </div>

      <LoadingSkeleton v-if="isLoading" type="tables" :count="2" />

      <div v-else class="row q-col-gutter-lg">
        <!-- Toggle -->
        <div class="col-12 col-md-6">
          <q-card class="setting-card">
            <q-card-section>
              <div class="row items-center justify-between no-wrap">
                <div class="q-pr-md">
                  <div class="text-subtitle2 text-weight-bold">
                    เปิดธีม{{ themeLabel }}ให้ลูกค้า
                  </div>
                  <div class="text-caption text-grey-7">
                    {{
                      enabled
                        ? 'เปิดใช้งาน: ลูกค้าเห็นสีและการตกแต่งตามเทศกาล'
                        : 'ปิดใช้งาน: ลูกค้าเห็นหน้าสั่งอาหารแบบปกติ'
                    }}
                  </div>
                </div>
                <q-toggle v-model="enabled" color="primary" keep-color size="lg" />
              </div>
            </q-card-section>
            <q-separator />
            <q-card-section class="text-caption text-grey-7">
              การเปลี่ยนแปลงจะแสดงบนหน้าลูกค้าภายในประมาณ 1 นาทีหลังบันทึก โดยไม่ต้องรีเฟรชหน้า
            </q-card-section>
          </q-card>
        </div>

        <!-- Preview -->
        <div class="col-12 col-md-6">
          <q-card class="setting-card">
            <q-card-section>
              <div class="text-subtitle2 text-weight-bold q-mb-sm">ตัวอย่างหน้าลูกค้า</div>
              <div
                class="customer-layout preview-box"
                :class="{ 'theme-christmas': enabled && theme === 'christmas' }"
              >
                <div v-if="enabled && theme === 'christmas'" class="preview-lights">
                  <span v-for="n in 10" :key="n" class="preview-bulb"></span>
                </div>
                <div class="preview-title">
                  <span v-if="enabled && theme === 'christmas'" aria-hidden="true">🎄 </span
                  >{{ restaurant?.name || 'ร้านอาหาร' }}
                </div>
                <div class="preview-actions">
                  <q-btn unelevated no-caps color="primary" label="ดูตะกร้าอาหาร" />
                  <span class="preview-price">฿120</span>
                </div>
              </div>
            </q-card-section>
          </q-card>
        </div>
      </div>
    </div>
  </q-page>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useNotify } from 'src/composables/useNotify';
import { fetchRestaurant, updateFestivalTheme } from 'src/services/restaurantService';
import LoadingSkeleton from 'src/components/LoadingSkeleton.vue';
import type { Restaurant } from 'src/types/database';

const { notifySuccess, notifyError } = useNotify();

const THEME_LABELS: Record<string, string> = { christmas: 'คริสต์มาส' };

const isLoading = ref(true);
const isSaving = ref(false);
const restaurant = ref<Restaurant | null>(null);
const enabled = ref(true);
const theme = ref('christmas');

const themeLabel = computed(() => THEME_LABELS[theme.value] ?? 'เทศกาล');

onMounted(async () => {
  try {
    const res = await fetchRestaurant();
    if (res) {
      restaurant.value = res;
      enabled.value = res.festival_theme_enabled ?? true;
      theme.value = res.festival_theme || 'christmas';
    }
  } catch (err) {
    notifyError({
      title: 'โหลดข้อมูลร้านค้าไม่สำเร็จ',
      message: err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการโหลดการตั้งค่าธีม',
    });
  } finally {
    isLoading.value = false;
  }
});

async function handleSave() {
  if (!restaurant.value) return;
  isSaving.value = true;
  try {
    restaurant.value = await updateFestivalTheme(restaurant.value.id, {
      enabled: enabled.value,
      theme: theme.value,
    });
    notifySuccess({
      title: 'บันทึกสำเร็จ',
      message: enabled.value ? `เปิดธีม${themeLabel.value}ให้ลูกค้าแล้ว` : 'ปิดธีมเทศกาลแล้ว',
    });
  } catch (err) {
    notifyError({
      title: 'บันทึกไม่สำเร็จ',
      message: err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการบันทึกธีม',
    });
  } finally {
    isSaving.value = false;
  }
}
</script>

<style scoped>
.theme-page {
  background: var(--color-background);
}

.theme-container {
  max-width: 1000px;
  margin: 0 auto;
}

.page-title {
  color: var(--color-text-primary);
  line-height: 1.2;
}

.save-btn {
  padding: 8px 24px;
  font-weight: 600;
  box-shadow: var(--shadow-subtle);
}

.setting-card {
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-subtle);
}

.preview-box {
  position: relative;
  min-height: 0 !important;
  padding: 22px 16px 16px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-lg);
  background: var(--color-background);
  overflow: hidden;
}

.preview-title {
  font-weight: 700;
  font-size: 1.05rem;
  color: var(--color-text-primary);
  margin-bottom: 14px;
}

.preview-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.preview-price {
  font-weight: 800;
  color: var(--color-primary);
}

.preview-lights {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  justify-content: space-around;
}

.preview-bulb {
  width: 7px;
  height: 10px;
  border-radius: 50% 50% 55% 55%;
  background: #c62828;
  box-shadow: 0 0 8px 1px #c62828;
}

.preview-bulb:nth-child(4n + 2) {
  background: #2e7d32;
  box-shadow: 0 0 8px 1px #2e7d32;
}

.preview-bulb:nth-child(4n + 3) {
  background: #f2b705;
  box-shadow: 0 0 8px 1px #f2b705;
}

.preview-bulb:nth-child(4n) {
  background: #ffffff;
  box-shadow: 0 0 8px 1px #cfd8dc;
}
</style>
