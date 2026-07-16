// Discrete-event simulation of a single shift: orders arrive over time,
// idle pickers are assigned orders and travel/pick sequentially through
// each order's items, congestion is tracked as time-weighted concurrent
// aisle occupancy, and forklifts respond to per-location replenishment
// triggers. Pure TypeScript, no framework dependency, mirroring
// optimizationEngine.js's "pure functions, unit-testable" approach on the
// frontend.
//
// Simplifications, deliberate and documented rather than hidden:
// - Travel time between two picks is proportional to the difference in
//   their `distance` (distance-from-dock) values, not true 2D pathing --
//   consistent with how `distance` is already used as a scalar proxy
//   everywhere else in the app, not a new modeling paradigm.
// - Forklifts are assumed to travel at a fixed multiple of picker speed
//   (FORKLIFT_SPEED_MULTIPLIER) rather than exposing a separate input,
//   to keep the configuration surface small.
// - No batch picking: each picker works one order start-to-finish before
//   taking the next.

import type {
  SimulationInput,
  SimulationResult,
  SimEvent,
  SimLocation,
  SimAssignment,
} from "./types.js";

const FORKLIFT_SPEED_MULTIPLIER = 2;
const EVENT_LOG_CAP = 500;

function seededRandom(seed: number) {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

type EventType =
  | "ORDER_ARRIVAL"
  | "PICKER_ARRIVE"
  | "PICKER_FINISH_PICK"
  | "REPLENISHMENT_NEEDED"
  | "FORKLIFT_ARRIVE"
  | "FORKLIFT_FINISH";

interface QueueEvent {
  time: number;
  type: EventType;
  payload: unknown;
}

// Simple binary min-heap keyed by event time -- orders/picks/replenishment
// trips can total several thousand events for larger inputs, so this
// avoids O(n log n) re-sorts on every push.
class EventQueue {
  private heap: QueueEvent[] = [];

  push(e: QueueEvent) {
    this.heap.push(e);
    let i = this.heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.heap[parent].time <= this.heap[i].time) break;
      [this.heap[parent], this.heap[i]] = [this.heap[i], this.heap[parent]];
      i = parent;
    }
  }

  pop(): QueueEvent | undefined {
    if (this.heap.length === 0) return undefined;
    const top = this.heap[0];
    const last = this.heap.pop()!;
    if (this.heap.length > 0) {
      this.heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        let smallest = i;
        if (l < this.heap.length && this.heap[l].time < this.heap[smallest].time) smallest = l;
        if (r < this.heap.length && this.heap[r].time < this.heap[smallest].time) smallest = r;
        if (smallest === i) break;
        [this.heap[smallest], this.heap[i]] = [this.heap[i], this.heap[smallest]];
        i = smallest;
      }
    }
    return top;
  }

  get size() {
    return this.heap.length;
  }
}

interface OrderItem {
  sku: string;
  locationId: string;
  distance: number;
  aisle: number;
}

interface Order {
  id: number;
  arrivalTime: number;
  items: OrderItem[];
  nextItemIndex: number;
  currentPickerPos: number;
}

interface Picker {
  id: number;
  idle: boolean;
  pos: number;
  busyMinutes: number;
  currentOrder: Order | null;
}

interface Forklift {
  id: number;
  idle: boolean;
  busyMinutes: number;
}

function weightedSample(items: OrderItem[], weights: number[], count: number, rand: () => number): OrderItem[] {
  const pool = items.map((it, i) => ({ it, w: weights[i] || 1 }));
  const picked: OrderItem[] = [];
  for (let k = 0; k < count && pool.length > 0; k++) {
    const total = pool.reduce((s, p) => s + p.w, 0);
    let r = rand() * total;
    let idx = 0;
    for (; idx < pool.length; idx++) {
      r -= pool[idx].w;
      if (r <= 0) break;
    }
    idx = Math.min(idx, pool.length - 1);
    picked.push(pool[idx].it);
    pool.splice(idx, 1);
  }
  return picked;
}

export function runSimulation(input: SimulationInput): SimulationResult {
  const { locations, assignments, shift, replenishment, orderArrival } = input;
  const rand = seededRandom(orderArrival.randomSeed || 1);

  const locById = new Map<string, SimLocation>(locations.map((l) => [l.id, l]));
  const allItems: OrderItem[] = assignments
    .map((a: SimAssignment) => {
      const loc = locById.get(a.location);
      if (!loc) return null;
      return { sku: a.sku, locationId: a.location, distance: loc.distance, aisle: loc.aisle };
    })
    .filter((x): x is OrderItem => x !== null);
  const weights = allItems.map((_, i) => assignments[i]?.velocity ?? 1);

  const stock = new Map<string, number>(locations.map((l) => [l.id, replenishment.initialStock]));
  const pendingReplenishment = new Set<string>(); // locations with a replenishment already queued/in-flight

  const pickers: Picker[] = Array.from({ length: shift.pickerCount }, (_, i) => ({
    id: i,
    idle: true,
    pos: 0,
    busyMinutes: 0,
    currentOrder: null,
  }));
  const forklifts: Forklift[] = Array.from({ length: replenishment.forkliftCount }, (_, i) => ({
    id: i,
    idle: true,
    busyMinutes: 0,
  }));

  const pendingOrders: Order[] = [];
  const replenishmentQueue: string[] = [];

  // Time-weighted aisle occupancy: aisle -> { count, integral, lastChange }
  const aisleState = new Map<number, { count: number; integral: number; lastChange: number }>();
  function touchAisle(aisle: number, time: number, delta: number) {
    let s = aisleState.get(aisle);
    if (!s) {
      s = { count: 0, integral: 0, lastChange: time };
      aisleState.set(aisle, s);
    }
    s.integral += s.count * (time - s.lastChange);
    s.count += delta;
    s.lastChange = time;
  }

  const eventLog: SimEvent[] = [];
  function log(time: number, type: string, detail: string) {
    if (eventLog.length < EVENT_LOG_CAP) eventLog.push({ time, type, detail });
  }

  const queue = new EventQueue();

  // Pre-generate order arrivals via a Poisson-process approximation:
  // exponential inter-arrival gaps summing across the shift.
  const rate = orderArrival.totalOrders / shift.durationMinutes; // orders per minute
  let t = 0;
  let orderId = 0;
  const orders: Order[] = [];
  while (orderId < orderArrival.totalOrders && t < shift.durationMinutes) {
    const gap = rate > 0 ? -Math.log(1 - rand()) / rate : shift.durationMinutes;
    t += gap;
    if (t >= shift.durationMinutes) break;
    const itemCount = Math.max(
      1,
      Math.round(orderArrival.minItemsPerOrder + rand() * (orderArrival.maxItemsPerOrder - orderArrival.minItemsPerOrder))
    );
    const items = weightedSample(allItems, weights, itemCount, rand);
    const order: Order = { id: orderId, arrivalTime: t, items, nextItemIndex: 0, currentPickerPos: 0 };
    orders.push(order);
    queue.push({ time: t, type: "ORDER_ARRIVAL", payload: order });
    orderId++;
  }

  let ordersCompleted = 0;
  let cycleTimeSum = 0;
  let picksCompleted = 0;

  function assignOrderToPicker(order: Order, picker: Picker, atTime: number) {
    picker.idle = false;
    picker.currentOrder = order;
    order.currentPickerPos = picker.pos;
    advanceToNextItem(order, picker, atTime);
  }

  function advanceToNextItem(order: Order, picker: Picker, atTime: number) {
    if (order.nextItemIndex >= order.items.length) {
      // order complete
      ordersCompleted++;
      cycleTimeSum += atTime - order.arrivalTime;
      picker.idle = true;
      picker.currentOrder = null;
      if (atTime < shift.durationMinutes && pendingOrders.length > 0) {
        const next = pendingOrders.shift()!;
        assignOrderToPicker(next, picker, atTime);
      }
      return;
    }
    const item = order.items[order.nextItemIndex];
    const travelMinutes = Math.abs(order.currentPickerPos - item.distance) / shift.pickerSpeed;
    const arriveTime = atTime + travelMinutes;
    queue.push({ time: arriveTime, type: "PICKER_ARRIVE", payload: { order, picker, item } });
  }

  function dispatchReplenishmentIfPossible(atTime: number) {
    if (atTime >= shift.durationMinutes) return;
    while (replenishmentQueue.length > 0) {
      const forklift = forklifts.find((f) => f.idle);
      if (!forklift) break;
      const locationId = replenishmentQueue.shift()!;
      const loc = locById.get(locationId)!;
      forklift.idle = false;
      const travelMinutes = (replenishment.sourceDistance + loc.distance) / (shift.pickerSpeed * FORKLIFT_SPEED_MULTIPLIER);
      queue.push({ time: atTime + travelMinutes, type: "FORKLIFT_ARRIVE", payload: { forklift, locationId, startTime: atTime } });
    }
  }

  let replenishmentTripCount = 0;

  while (queue.size > 0) {
    const ev = queue.pop()!;
    const time = ev.time;

    if (ev.type === "ORDER_ARRIVAL") {
      const order = ev.payload as Order;
      const picker = pickers.find((p) => p.idle);
      if (picker && time < shift.durationMinutes) {
        assignOrderToPicker(order, picker, time);
      } else {
        pendingOrders.push(order);
      }
    } else if (ev.type === "PICKER_ARRIVE") {
      const { order, picker, item } = ev.payload as { order: Order; picker: Picker; item: OrderItem };
      touchAisle(item.aisle, time, 1);
      const travelMinutes = Math.abs(order.currentPickerPos - item.distance) / shift.pickerSpeed;
      picker.busyMinutes += travelMinutes;
      picker.pos = item.distance;
      order.currentPickerPos = item.distance;
      const pickMinutes = shift.pickTimeSeconds / 60;
      picker.busyMinutes += pickMinutes;
      log(time, "PICKER_ARRIVE", `picker ${picker.id} at ${item.locationId} for order ${order.id}`);
      queue.push({ time: time + pickMinutes, type: "PICKER_FINISH_PICK", payload: { order, picker, item } });
    } else if (ev.type === "PICKER_FINISH_PICK") {
      const { order, picker, item } = ev.payload as { order: Order; picker: Picker; item: OrderItem };
      touchAisle(item.aisle, time, -1);
      picksCompleted++;
      const remaining = (stock.get(item.locationId) ?? replenishment.initialStock) - 1;
      stock.set(item.locationId, remaining);
      if (remaining <= replenishment.triggerQuantity && !pendingReplenishment.has(item.locationId)) {
        pendingReplenishment.add(item.locationId);
        replenishmentQueue.push(item.locationId);
        log(time, "REPLENISHMENT_NEEDED", `location ${item.locationId} at ${remaining}`);
        dispatchReplenishmentIfPossible(time);
      }
      order.nextItemIndex++;
      advanceToNextItem(order, picker, time);
    } else if (ev.type === "FORKLIFT_ARRIVE") {
      const { forklift, locationId } = ev.payload as { forklift: Forklift; locationId: string; startTime: number };
      const travelMinutes = (replenishment.sourceDistance + (locById.get(locationId)?.distance ?? 0)) / (shift.pickerSpeed * FORKLIFT_SPEED_MULTIPLIER);
      forklift.busyMinutes += travelMinutes;
      const replenishMinutes = replenishment.replenishTimeSeconds / 60;
      forklift.busyMinutes += replenishMinutes;
      queue.push({ time: time + replenishMinutes, type: "FORKLIFT_FINISH", payload: { forklift, locationId } });
    } else if (ev.type === "FORKLIFT_FINISH") {
      const { forklift, locationId } = ev.payload as { forklift: Forklift; locationId: string };
      stock.set(locationId, (stock.get(locationId) ?? 0) + replenishment.restockQuantity);
      pendingReplenishment.delete(locationId);
      replenishmentTripCount++;
      forklift.idle = true;
      log(time, "FORKLIFT_FINISH", `restocked ${locationId}`);
      dispatchReplenishmentIfPossible(time);
    }
  }

  // Close out aisle-occupancy integrals to the end of shift.
  for (const s of aisleState.values()) {
    s.integral += s.count * (shift.durationMinutes - s.lastChange);
  }
  const aisleAverages = [...aisleState.values()].map((s) => s.integral / shift.durationMinutes);
  const peak = aisleAverages.length ? Math.max(...aisleAverages) : 0;
  const avg = aisleAverages.length ? aisleAverages.reduce((a, b) => a + b, 0) / aisleAverages.length : 0;
  const congestionIndex = avg > 0 ? peak / avg : 1;

  const pickerUtilizationPct =
    pickers.length > 0 ? (pickers.reduce((s, p) => s + p.busyMinutes, 0) / (pickers.length * shift.durationMinutes)) * 100 : 0;
  const forkliftUtilizationPct =
    forklifts.length > 0 ? (forklifts.reduce((s, f) => s + f.busyMinutes, 0) / (forklifts.length * shift.durationMinutes)) * 100 : 0;

  return {
    ordersCompleted,
    ordersBacklogged: pendingOrders.length,
    totalPicksCompleted: picksCompleted,
    avgOrderCycleTimeMinutes: ordersCompleted > 0 ? cycleTimeSum / ordersCompleted : 0,
    pickerUtilizationPct: Math.min(100, pickerUtilizationPct),
    forkliftUtilizationPct: Math.min(100, forkliftUtilizationPct),
    congestionIndex,
    replenishmentTripCount,
    eventLog,
  };
}
