<template>
  <q-page class="queue-page q-pa-md">
    <!-- Loading Skeleton -->
    <LoadingSkeleton v-if="isLoading" type="queue" />

    <template v-else>
      <!-- Queue Header Bar & View Switcher -->
      <QueueHeader
        v-model:view-mode="viewMode"
        :active-orders-count="kitchenGroups.length"
        :pending-fry-count="pendingFryCount"
        :pending-rice-count="pendingRiceCount"
      />

      <!-- Station Views -->
      <!-- VIEW 1: FOCUS COOK SLIP MODE -->
      <FocusModeView
        v-if="viewMode === 'focus'"
        :groups="kitchenGroups"
        :menu-items-map="menuItemsMap"
        :categories-map="categoriesMap"
        @edit="openEditOrderDialog"
        @history="openOrderHistoryDialog"
        @advance-group="advanceGroup"
        @toggle-item="handleToggleItem"
      />

      <!-- VIEW 2: FRY STATION MODE -->
      <FryStationView
        v-else-if="viewMode === 'fry'"
        :orders="queueStore.orders"
        :menu-items-map="menuItemsMap"
      />

      <!-- VIEW 3: RICE STATION MODE -->
      <RiceStationView
        v-else-if="viewMode === 'rice'"
        :orders="queueStore.orders"
        :menu-items-map="menuItemsMap"
        :categories-map="categoriesMap"
      />

      <!-- Kitchen Order Edit Dialog -->
      <EditOrderModal
        v-if="editingOrder"
        v-model="showEditModal"
        :order="editingOrder"
        :is-kitchen="true"
        @saved="onOrderEdited"
      />

      <!-- Order Revision History Modal -->
      <OrderHistoryModal
        v-if="historyOrder"
        v-model="showHistoryModal"
        :order-id="historyOrder.id"
        :queue-number="historyOrder.queue_number"
      />
    </template>
  </q-page>
</template>

<script setup lang="ts">
import { ref, computed, toRef, onMounted, onUnmounted } from 'vue';
import { useQueueStore } from 'src/stores/queueStore';
import { useMenuStore } from 'src/stores/menuStore';
import { useNotify } from 'src/composables/useNotify';
import { useFryStation } from 'src/composables/useFryStation';
import { useRiceStation } from 'src/composables/useRiceStation';
import { useElapsedTimer } from 'src/composables/useElapsedTimer';
import { fetchTodayOrders, advanceOrderStatus, setOrderItemsCompleted } from 'src/services/orderService';
import { supabase } from 'src/services/supabase';
import { formatQueueNumber, formatPrice } from 'src/utils/formatters';
import { isTakeawayName } from 'src/services/tableService';
import { OrderStatus } from 'src/types/enums';
import { groupAdjacentOrders } from 'src/utils/kitchenGrouping';
import type { OrderWithItems } from 'src/types/database';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { playNewOrderChime, playStatusDoneChime } from 'src/utils/audioService';

import LoadingSkeleton from 'src/components/LoadingSkeleton.vue';
import EditOrderModal from 'src/components/EditOrderModal.vue';
import OrderHistoryModal from 'src/components/OrderHistoryModal.vue';
import QueueHeader from 'src/components/queue/QueueHeader.vue';
import FocusModeView from 'src/components/queue/FocusModeView.vue';
import FryStationView from 'src/components/queue/FryStationView.vue';
import RiceStationView from 'src/components/queue/RiceStationView.vue';

const queueStore = useQueueStore();
const menuStore = useMenuStore();
const { notifySuccess, notifyError, notifyWarning } = useNotify();
const { release: releaseElapsedTimer } = useElapsedTimer();

const isLoading = ref(true);
const viewMode = ref<'focus' | 'fry' | 'rice'>('focus');

const menuItemsMap = computed(() => new Map(menuStore.items.map((i) => [i.id, i])));
const categoriesMap = computed(() => new Map(menuStore.categories.map((c) => [c.id, c])));

// Active kitchen orders (QUEUED + PREPARING + PREPARED)
const activeKitchenOrders = computed(() => {
  return queueStore.orders
    .filter(
      (o) =>
        o.status === OrderStatus.QUEUED ||
        o.status === OrderStatus.PREPARING ||
        o.status === OrderStatus.PREPARED,
    )
    .sort((a, b) => a.queue_number - b.queue_number);
});

// Same-table orders that sit next to each other are shown as one slip
const kitchenGroups = computed(() => groupAdjacentOrders(activeKitchenOrders.value));

// Stations composables to track badge counts
const ordersRef = toRef(queueStore, 'orders');
const { pendingFryCount } = useFryStation(ordersRef, menuItemsMap);
const { pendingRiceCount } = useRiceStation(ordersRef, menuItemsMap, categoriesMap);

// Edit & History Modal States
const showEditModal = ref(false);
const editingOrder = ref<OrderWithItems | null>(null);

const showHistoryModal = ref(false);
const historyOrder = ref<OrderWithItems | null>(null);

function openEditOrderDialog(order: OrderWithItems) {
  editingOrder.value = order;
  showEditModal.value = true;
}

function openOrderHistoryDialog(order: OrderWithItems) {
  historyOrder.value = order;
  showHistoryModal.value = true;
}

async function onOrderEdited() {
  const orders = await fetchTodayOrders();
  queueStore.setOrders(orders);
  if (editingOrder.value) {
    const updated = orders.find((o) => o.id === editingOrder.value?.id);
    if (updated) {
      editingOrder.value = updated;
    }
  }
}

function getTableName(order: OrderWithItems): string {
  const rawName = order.table_session?.table?.name;
  const customerName = order.table_session?.customer_name;
  if (rawName) {
    if (isTakeawayName(rawName) && customerName) {
      return `สั่งกลับบ้าน (${customerName})`;
    }
    return rawName;
  }
  if (customerName) {
    return `สั่งกลับบ้าน (${customerName})`;
  }
  return 'หน้าร้าน / กลับบ้าน';
}

// Track known order revisions to detect actual customer edits
const knownRevisions = new Map<string, number>();

function updateKnownRevisions(orders: { id: string; revision?: number }[]) {
  knownRevisions.clear();
  for (const o of orders) {
    if (o.revision !== undefined) {
      knownRevisions.set(o.id, o.revision);
    }
  }
}

// Client Device ID to distinguish broadcast origin across iPads
const clientDeviceId = (() => {
  let id = sessionStorage.getItem('kds_device_id');
  if (!id) {
    id = 'kds_' + Math.random().toString(36).substring(2, 10);
    sessionStorage.setItem('kds_device_id', id);
  }
  return id;
})();

// Realtime Channel & Debounced Reload
let realtimeChannel: RealtimeChannel | null = null;
let reloadTimeout: ReturnType<typeof setTimeout> | null = null;

function debouncedOrdersReload(onFinish?: (orders: OrderWithItems[]) => void, delayMs = 250) {
  if (reloadTimeout) clearTimeout(reloadTimeout);
  reloadTimeout = setTimeout(() => {
    void (async () => {
      try {
        const orders = await fetchTodayOrders();
        queueStore.setOrders(orders);
        onFinish?.(orders);
      } catch (e) {
        console.error('Failed to reload orders:', e);
      }
    })();
  }, delayMs);
}

onMounted(async () => {
  void menuStore.loadMenu();

  try {
    const orders = await fetchTodayOrders();
    queueStore.setOrders(orders);
    updateKnownRevisions(orders);
  } finally {
    isLoading.value = false;
  }

  realtimeChannel = supabase
    .channel('orders:kitchen_queue')
    .on('broadcast', { event: 'kitchen_item_toggled' }, ({ payload }) => {
      if (payload && payload.senderId !== clientDeviceId) {
        queueStore.setItemCompleted(payload.orderId, payload.itemIds, payload.isCompleted);
        if (payload.isAllCompleted) {
          playStatusDoneChime();
        }
      }
    })
    .on('broadcast', { event: 'kitchen_status_advanced' }, ({ payload }) => {
      if (payload && payload.senderId !== clientDeviceId) {
        queueStore.updateOrderStatusOptimistic(payload.orderId, payload.newStatus);
        if (payload.newStatus === OrderStatus.PREPARED || payload.newStatus === OrderStatus.SERVED) {
          playStatusDoneChime();
        }
      }
    })
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'orders',
      },
      (payload) => {
        const prevRevisions = new Map(knownRevisions);

        debouncedOrdersReload((orders) => {
          updateKnownRevisions(orders);

          if (payload.eventType === 'INSERT') {
            const insertedId = (payload.new as { id?: string })?.id;
            const newOrder = orders.find((o) => o.id === insertedId);
            if (newOrder && newOrder.status !== OrderStatus.SERVED) {
              const tableName = getTableName(newOrder);
              const queueNumber = newOrder.queue_number;
              const qNumStr = formatQueueNumber(queueNumber);
              const itemCount =
                newOrder.items?.reduce((sum, item) => sum + (item.quantity || 1), 0) ||
                newOrder.items?.length ||
                1;
              const priceText = newOrder.total_amount
                ? ` • ยอดรวม ${formatPrice(newOrder.total_amount)}`
                : '';

              // Same table ordered again right after its previous round → "สั่งเพิ่ม"
              const group = kitchenGroups.value.find((g) =>
                g.orders.some((o) => o.id === newOrder.id),
              );
              const isAddOn = !!group && group.orders[0]?.id !== newOrder.id;

              if (isAddOn) {
                playNewOrderChime(undefined, `${tableName} สั่งเพิ่ม`);
                notifySuccess(`คิว ${qNumStr} • ${tableName}`, {
                  title: '➕ โต๊ะเดิมสั่งเพิ่ม!',
                  caption: `${itemCount} รายการอาหาร${priceText}`,
                  timeout: 4500,
                });
              } else {
                playNewOrderChime(undefined, { tableName, queueNumber });
                notifySuccess(`คิว ${qNumStr} • ${tableName}`, {
                  title: '🔔 มีออเดอร์ใหม่เข้ามา!',
                  caption: `${itemCount} รายการอาหาร${priceText}`,
                  timeout: 3500,
                });
              }
            }
          }

          if (payload.eventType === 'UPDATE') {
            const newData = payload.new as {
              id?: string;
              revision?: number;
              status?: OrderStatus;
            };
            const prevRevision = newData.id ? (prevRevisions.get(newData.id) ?? 1) : 1;
            if (newData.revision && newData.revision > 1 && newData.revision > prevRevision) {
              const updatedOrder = orders.find((o) => o.id === newData.id);
              const tableName = updatedOrder ? getTableName(updatedOrder) : 'ออเดอร์';
              const qNumStr = updatedOrder ? formatQueueNumber(updatedOrder.queue_number) : '';

              playNewOrderChime(undefined, 'ลูกค้ามีการแก้ไขรายการอาหาร');
              notifyWarning(`คิว ${qNumStr} (${tableName}) มีการปรับเปลี่ยนรายการ`, {
                title: '⚠️ ลูกค้าแก้ไขออเดอร์',
                caption: 'กรุณาตรวจสอบจำนวนหรือตัวเลือกที่มีการเปลี่ยนแปลงในครัว',
                timeout: 3500,
              });
            }
            if (newData.status === OrderStatus.PREPARED) {
              playStatusDoneChime();
            }
          }
        });
      },
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'table_sessions',
      },
      () => {
        debouncedOrdersReload();
      },
    )
    .subscribe();
});

onUnmounted(() => {
  if (realtimeChannel) {
    void supabase.removeChannel(realtimeChannel);
  }
  if (reloadTimeout) {
    clearTimeout(reloadTimeout);
  }
  releaseElapsedTimer();
});

/**
 * Handle dish checklist item toggling with 0ms Optimistic UI + <50ms Realtime Broadcast
 */
async function handleToggleItem(orderId: string, itemIds: string[], isCompleted: boolean) {
  // 1. Instant local optimistic update (0ms response)
  queueStore.setItemCompleted(orderId, itemIds, isCompleted);

  // Check if all items in this order are completed
  const targetOrder = queueStore.orders.find((o) => o.id === orderId);
  const isAllCompleted =
    targetOrder && targetOrder.items && targetOrder.items.length > 0
      ? targetOrder.items.every((it) => it.is_completed)
      : false;

  // 2. Broadcast immediately to peer iPad screens (<50ms sync)
  if (realtimeChannel) {
    void realtimeChannel.send({
      type: 'broadcast',
      event: 'kitchen_item_toggled',
      payload: {
        orderId,
        itemIds,
        isCompleted,
        isAllCompleted,
        senderId: clientDeviceId,
      },
    });
  }

  // 3. Persist to PostgreSQL in background
  try {
    await setOrderItemsCompleted(itemIds, isCompleted);
  } catch (err) {
    console.error('Failed to persist item completion status:', err);
    // Rollback on error
    queueStore.setItemCompleted(orderId, itemIds, !isCompleted);
    notifyError('ไม่สามารถบันทึกสถานะเมนูได้ กรุณาลองใหม่อีกครั้ง');
  }
}

async function advanceStatus(orderId: string, newStatus: OrderStatus) {
  const targetOrder = queueStore.orders.find((o) => o.id === orderId);
  const previousStatus = targetOrder ? targetOrder.status : null;
  const tableName = targetOrder ? getTableName(targetOrder) : '';
  const qNumStr = targetOrder ? formatQueueNumber(targetOrder.queue_number) : '';

  // 1. Instant local optimistic update (0ms response)
  queueStore.updateOrderStatusOptimistic(orderId, newStatus);

  // 2. Broadcast immediately to peer iPad screens (<50ms sync)
  if (realtimeChannel) {
    void realtimeChannel.send({
      type: 'broadcast',
      event: 'kitchen_status_advanced',
      payload: {
        orderId,
        newStatus,
        senderId: clientDeviceId,
      },
    });
  }

  // 3. Notifications
  if (newStatus === OrderStatus.PREPARING) {
    notifySuccess(`โต๊ะ: ${tableName || 'สั่งกลับบ้าน'}`, {
      title: `รับออเดอร์แล้ว 🔥 • คิว ${qNumStr}`,
      caption: 'เริ่มขั้นตอนเตรียมและปรุงอาหารตามลำดับ',
      timeout: 2000,
    });
  } else if (newStatus === OrderStatus.PREPARED) {
    notifySuccess(`พร้อมเสิร์ฟที่ ${tableName || 'จุดรับอาหารกลับบ้าน'}`, {
      title: `เตรียมอาหารเสร็จแล้ว ✅ • คิว ${qNumStr}`,
      caption: 'กรุณานำอาหารไปเสิร์ฟให้ลูกค้า',
      timeout: 2000,
    });
  } else if (newStatus === OrderStatus.SERVED) {
    notifySuccess(`คิว ${qNumStr} (${tableName || 'สั่งกลับบ้าน'})`, {
      title: 'ส่งออเดอร์เรียบร้อยแล้ว 🍽️',
      caption: 'เสร็จสิ้นขั้นตอนและปิดงานในครัวของออเดอร์นี้',
      timeout: 2000,
    });
  } else {
    notifySuccess('อัปเดตสถานะสำเร็จ', {
      title: `คิว ${qNumStr}`,
    });
  }

  // 4. Server call
  try {
    await advanceOrderStatus(orderId, newStatus);
  } catch (err) {
    // Rollback to previous status if server rejected
    if (previousStatus) {
      queueStore.updateOrderStatusOptimistic(orderId, previousStatus);
    }
    const msg = err instanceof Error ? err.message : 'ไม่สามารถอัปเดตสถานะได้';
    notifyError(msg, {
      title: 'อัปเดตสถานะไม่สำเร็จ',
    });
  }
}

async function advanceStatusAndProceed(orderId: string, newStatus: OrderStatus) {
  await advanceStatus(orderId, newStatus);
  if (newStatus === OrderStatus.PREPARED || newStatus === OrderStatus.SERVED) {
    playStatusDoneChime();
  }
}

/**
 * Advance every round of a merged table slip at once.
 * A single round behaves exactly like before; several rounds share one toast
 * and only the rounds the server rejects are rolled back.
 */
async function advanceGroup(orderIds: string[], newStatus: OrderStatus) {
  const [onlyId] = orderIds;
  if (orderIds.length === 1 && onlyId) {
    await advanceStatusAndProceed(onlyId, newStatus);
    return;
  }

  const targets = orderIds
    .map((id) => queueStore.orders.find((o) => o.id === id))
    .filter((o): o is OrderWithItems => !!o);
  if (targets.length === 0) return;

  const previousStatus = new Map(targets.map((o) => [o.id, o.status]));
  const tableName = getTableName(targets[0]!);

  // 1. Optimistic update + broadcast to peer iPads
  for (const order of targets) {
    queueStore.updateOrderStatusOptimistic(order.id, newStatus);
    if (realtimeChannel) {
      void realtimeChannel.send({
        type: 'broadcast',
        event: 'kitchen_status_advanced',
        payload: { orderId: order.id, newStatus, senderId: clientDeviceId },
      });
    }
  }

  // 2. One toast for the whole table
  const roundsText = `${targets.length} รอบ`;
  if (newStatus === OrderStatus.PREPARING) {
    notifySuccess(`${tableName} • ${roundsText}`, {
      title: 'รับออเดอร์แล้ว 🔥',
      caption: 'เริ่มขั้นตอนเตรียมและปรุงอาหารตามลำดับ',
      timeout: 2000,
    });
  } else if (newStatus === OrderStatus.SERVED) {
    notifySuccess(`${tableName} • ${roundsText}`, {
      title: 'ส่งออเดอร์เรียบร้อยแล้ว 🍽️',
      caption: 'เสร็จสิ้นขั้นตอนและปิดงานในครัวของโต๊ะนี้',
      timeout: 2000,
    });
  } else {
    notifySuccess(`${tableName} • ${roundsText}`, { title: 'อัปเดตสถานะสำเร็จ' });
  }

  // 3. Server calls, rolling back only the rounds that failed
  const results = await Promise.allSettled(
    targets.map((o) => advanceOrderStatus(o.id, newStatus)),
  );
  let failedMessage = '';
  results.forEach((res, idx) => {
    if (res.status === 'rejected') {
      const order = targets[idx]!;
      const prev = previousStatus.get(order.id);
      if (prev) queueStore.updateOrderStatusOptimistic(order.id, prev);
      if (!failedMessage) {
        failedMessage =
          res.reason instanceof Error ? res.reason.message : 'ไม่สามารถอัปเดตสถานะได้';
      }
    }
  });
  if (failedMessage) {
    notifyError(failedMessage, { title: 'อัปเดตสถานะบางรอบไม่สำเร็จ' });
  }

  if (newStatus === OrderStatus.PREPARED || newStatus === OrderStatus.SERVED) {
    playStatusDoneChime();
  }
}
</script>

<style scoped>
.queue-page {
  background: var(--color-background, #fbf9f6);
  min-height: 100vh;
}
</style>
