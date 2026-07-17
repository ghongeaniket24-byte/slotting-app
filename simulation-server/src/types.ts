// Shared input/output contract for the discrete-event simulation. Kept
// separate from engine.ts so server.ts (the HTTP layer) only needs to
// import shapes, not implementation details.

export interface SimLocation {
  id: string;
  aisle: number;
  bin: number;
  distance: number;
}

export interface SimAssignment {
  sku: string;
  velocity: number;
  location: string; // location id
  distance: number;
}

export interface ShiftConfig {
  durationMinutes: number;
  pickerCount: number;
  pickerSpeed: number; // distance units per minute
  pickTimeSeconds: number; // fixed handling time per pick, once at the location
}

export interface ReplenishmentConfig {
  forkliftCount: number;
  initialStock: number; // starting on-hand stock at every location
  triggerQuantity: number; // remaining stock at/below this triggers a replenishment
  restockQuantity: number; // stock added per completed replenishment trip
  replenishTimeSeconds: number; // handling time once a forklift arrives
  sourceDistance: number; // distance from the replenishment source (e.g. dock) to location 0 -- forklift travel is sourceDistance + location.distance
}

export interface OrderArrivalConfig {
  totalOrders: number;
  minItemsPerOrder: number;
  maxItemsPerOrder: number;
  randomSeed: number;
}

export interface SimulationInput {
  locations: SimLocation[];
  assignments: SimAssignment[];
  shift: ShiftConfig;
  replenishment: ReplenishmentConfig;
  orderArrival: OrderArrivalConfig;
}

export interface SimEvent {
  time: number;
  type: string;
  detail: string;
}

// One 60-minute (or shorter, for a partial final hour) slice of the
// shift, so trends over the day are visible rather than only a single
// shift-aggregate number.
export interface HourlyBucket {
  hour: number; // 0-indexed
  startMinute: number;
  endMinute: number;
  ordersCompleted: number;
  picksCompleted: number;
  congestionIndex: number;
  pickerUtilizationPct: number;
  forkliftUtilizationPct: number;
  replenishmentTrips: number;
}

export interface SimulationResult {
  ordersCompleted: number;
  ordersBacklogged: number;
  totalPicksCompleted: number;
  avgOrderCycleTimeMinutes: number;
  pickerUtilizationPct: number;
  forkliftUtilizationPct: number;
  congestionIndex: number;
  replenishmentTripCount: number;
  hourlyBreakdown: HourlyBucket[];
  eventLog: SimEvent[];
}
