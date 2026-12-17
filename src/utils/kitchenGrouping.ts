/**
 * Kitchen queue grouping.
 *
 * Merges orders of the same table session that sit next to each other in the
 * kitchen queue into one "slip" (a group of rounds). This is a view-layer only
 * concern: every order keeps its own status, queue number and item checklist.
 */
import { OrderStatus } from 'src/types/enums';
import type { OrderWithItems } from 'src/types/database';

export interface KitchenOrderGroup {
  /** Stable key: id of the first round, so the card does not remount when a round is added. */
  key: string;
  sessionId: string;
  /** Rounds in queue order (oldest first). */
  orders: OrderWithItems[];
  /** Rounds that were added after earlier rounds were already started and not yet touched. */
  lateOrderIds: string[];
  hasLateAddition: boolean;
}

function hasCompletedItem(order: OrderWithItems): boolean {
  return (order.items || []).some((it) => Boolean(it.is_completed));
}

/** A round counts as "started" once it was accepted or any dish was ticked. */
export function isRoundStarted(order: OrderWithItems): boolean {
  return (
    order.status === OrderStatus.PREPARING ||
    order.status === OrderStatus.PREPARED ||
    hasCompletedItem(order)
  );
}

/**
 * A round is a "late addition" when staff already started earlier rounds of the
 * same group but have not touched this one yet (still QUEUED, nothing ticked).
 * It stops being one as soon as staff accept it or tick its first dish.
 */
export function isLateAddition(round: OrderWithItems, earlierRounds: OrderWithItems[]): boolean {
  if (earlierRounds.length === 0) return false;
  if (round.status !== OrderStatus.QUEUED) return false;
  if (hasCompletedItem(round)) return false;
  return earlierRounds.some(isRoundStarted);
}

/**
 * Group consecutive orders that share the same table session.
 * Input must already be sorted by queue_number and contain only active orders.
 */
export function groupAdjacentOrders(orders: OrderWithItems[]): KitchenOrderGroup[] {
  const groups: KitchenOrderGroup[] = [];

  for (const order of orders) {
    const last = groups[groups.length - 1];
    if (last && last.sessionId === order.table_session_id) {
      last.orders.push(order);
    } else {
      groups.push({
        key: order.id,
        sessionId: order.table_session_id,
        orders: [order],
        lateOrderIds: [],
        hasLateAddition: false,
      });
    }
  }

  for (const group of groups) {
    group.orders.forEach((round, idx) => {
      if (isLateAddition(round, group.orders.slice(0, idx))) {
        group.lateOrderIds.push(round.id);
      }
    });
    group.hasLateAddition = group.lateOrderIds.length > 0;
  }

  return groups;
}
