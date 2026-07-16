// Multi-objective slotting optimization engine.
//
// Pure functions, no React -- kept separate from Simulator.jsx so this can
// be unit-tested directly and reused by future what-if re-runs without UI
// coupling.
//
// Design note: when nothing beyond the defaults is configured (Simple
// preset, no weight/dimension/category/current-location data on SKUs, no
// maxWeight/capacity/zone on locations, no historical-order affinity
// data), runOptimization dispatches to legacyOptimization -- a verbatim
// copy of the original single-factor algorithm (sort SKUs by velocity
// desc, sort locations by distance asc, pair by rank). That's a
// deliberate choice, not laziness: it guarantees byte-for-byte identical
// output to the original model for every existing user who hasn't opted
// into the new inputs, rather than relying on the new weighted formula
// happening to reduce to the same thing.
//
// When any new input or non-Simple weight is present, weightedOptimization
// runs instead: a greedy weighted assignment. SKUs are processed in
// descending (velocity + pickFrequency) priority; each takes the
// minimum-cost remaining *eligible* location, where eligibility is a hard
// filter (weight capacity, volume/capacity fit, zone compatibility) and
// cost is a weighted sum of normalized objective terms (see
// weightedOptimization below). True global optimization of this class of
// problem is NP-hard, so this greedy heuristic -- explainable per
// decision, bounded by roughly min(skuCount, locationCount)^2 -- is the
// standard practical approach, not a simplification of a "real" model.

export function seededRandom(seed) {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function shuffle(arr, seed = 7) {
  const rand = seededRandom(seed);
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function maxOf(arr, fn, fallback = 1) {
  let m = -Infinity;
  for (const x of arr) {
    const v = fn(x);
    if (v > m) m = v;
  }
  return m === -Infinity ? fallback : Math.max(m, fallback);
}

export const DEFAULT_WEIGHTS = {
  distance: 1,
  laborTime: 0,
  congestion: 0,
  replenishment: 0,
  spaceFit: 0,
  slotStability: 0,
};

export const WEIGHT_PRESETS = {
  Simple: { ...DEFAULT_WEIGHTS },
  Balanced: { distance: 1, laborTime: 1, congestion: 0.5, replenishment: 0.5, spaceFit: 0.5, slotStability: 0.5 },
  "Labor-focused": { distance: 0.5, laborTime: 1, congestion: 0.5, replenishment: 1, spaceFit: 0.2, slotStability: 0.2 },
  "Stability-focused": { distance: 0.5, laborTime: 0.3, congestion: 0.2, replenishment: 0.2, spaceFit: 0.2, slotStability: 1 },
};

// Historical order-line data -> co-occurrence affinity between SKU pairs.
// Caps per-order pairwise work so a pathological "order" with thousands
// of lines can't hang the browser; real orders are small.
const MAX_ORDER_SIZE_FOR_AFFINITY = 200;

export function computeAffinity(orderRows) {
  const byOrder = new Map();
  for (const r of orderRows) {
    if (!r.orderId || !r.sku) continue;
    const key = String(r.orderId);
    if (!byOrder.has(key)) byOrder.set(key, new Set());
    byOrder.get(key).add(String(r.sku));
  }
  const affinity = new Map(); // skuId -> Map<partnerId, coOccurrenceCount>
  const bump = (a, b) => {
    if (!affinity.has(a)) affinity.set(a, new Map());
    const m = affinity.get(a);
    m.set(b, (m.get(b) || 0) + 1);
  };
  for (const skuSet of byOrder.values()) {
    if (skuSet.size > MAX_ORDER_SIZE_FOR_AFFINITY) continue;
    const items = [...skuSet];
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        bump(items[i], items[j]);
        bump(items[j], items[i]);
      }
    }
  }
  return affinity;
}

function isEligible(sku, location) {
  if (location.maxWeight != null && (sku.weight ?? 1) > location.maxWeight) return false;
  if (location.capacity != null && (sku.volume ?? 1) > location.capacity) return false;
  if (location.zone != null && sku.category !== location.zone) return false;
  return true;
}

function isDefaultScenario(skus, locations, weights, affinity) {
  const weightsAreDefault = Object.keys(DEFAULT_WEIGHTS).every(
    (k) => (weights[k] ?? DEFAULT_WEIGHTS[k]) === DEFAULT_WEIGHTS[k]
  );
  if (!weightsAreDefault) return false;
  if (affinity && affinity.size > 0) return false;
  if (
    skus.some(
      (s) =>
        (s.weight ?? 1) !== 1 ||
        (s.volume ?? 1) !== 1 ||
        s.category != null ||
        s.currentLocation != null ||
        (s.pickFrequency != null && s.pickFrequency !== s.velocity)
    )
  )
    return false;
  if (locations.some((l) => l.maxWeight != null || l.capacity != null || l.zone != null)) return false;
  return true;
}

// Original single-factor algorithm, unchanged from before this pass.
function legacyOptimization(skus, locations) {
  const n = Math.min(skus.length, locations.length);
  const skuSet = skus.slice(0, n);
  const locSet = locations.slice(0, n);

  const baselineLocs = shuffle(locSet);
  const baselineCost = skuSet.reduce((sum, s, i) => sum + s.velocity * baselineLocs[i].distance, 0);
  const baselineAssignments = skuSet.map((s, i) => ({ sku: s.id, velocity: s.velocity, location: baselineLocs[i].id, distance: baselineLocs[i].distance }));

  const rankedSkus = [...skuSet].sort((a, b) => b.velocity - a.velocity);
  const rankedLocs = [...locSet].sort((a, b) => a.distance - b.distance);
  const optimizedCost = rankedSkus.reduce((sum, s, i) => sum + s.velocity * rankedLocs[i].distance, 0);

  const improvementPct = baselineCost > 0 ? ((baselineCost - optimizedCost) / baselineCost) * 100 : 0;

  const assignments = rankedSkus
    .map((s, i) => ({ sku: s.id, velocity: s.velocity, location: rankedLocs[i].id, distance: rankedLocs[i].distance }))
    .sort((a, b) => b.velocity - a.velocity);

  return { baselineCost, optimizedCost, improvementPct, assignments, baselineAssignments, n, excludedCount: 0, weights: DEFAULT_WEIGHTS };
}

function weightedOptimization(skus, locations, weights, affinity) {
  // Deliberately does NOT pre-slice skus/locations to n = min(skus.length,
  // locations.length) by array position the way the legacy path does --
  // that would silently (a) exclude a SKU's actual current location from
  // the candidate pool if it happened to sit past position n, breaking
  // slot stability, and (b) for uploaded data not already sorted by
  // velocity, truncate by upload order rather than by priority when there
  // are more SKUs than locations. Instead, both the baseline and the
  // greedy loop below work over the FULL pools and cap themselves
  // naturally once locations run out.
  const locationById = new Map(locations.map((l) => [l.id, l]));

  // Baseline ("generic putaway"): random among constraint-eligible
  // locations -- random-but-valid vs optimized-and-valid stays fair.
  const baselineRemaining = shuffle(locations);
  const baselineAssignments = [];
  for (const s of skus) {
    if (baselineRemaining.length === 0) break;
    const idx = baselineRemaining.findIndex((l) => isEligible(s, l));
    if (idx === -1) continue;
    const loc = baselineRemaining[idx];
    baselineRemaining.splice(idx, 1);
    baselineAssignments.push({ sku: s.id, velocity: s.velocity, location: loc.id, distance: loc.distance });
  }
  const baselineCost = baselineAssignments.reduce((sum, a) => sum + a.velocity * a.distance, 0);

  const maxVelocity = maxOf(skus, (s) => s.velocity);
  const maxPickFrequency = maxOf(skus, (s) => s.pickFrequency ?? s.velocity);
  const maxWeightVal = maxOf(skus, (s) => s.weight ?? 1);
  const maxDistance = maxOf(locations, (l) => l.distance);
  const totalVelocity = skus.reduce((sum, s) => sum + s.velocity, 0) || 1;
  let maxAffinityCount = 1;
  for (const m of affinity.values()) for (const v of m.values()) if (v > maxAffinityCount) maxAffinityCount = v;

  const prioritized = [...skus].sort(
    (a, b) => b.velocity + (b.pickFrequency ?? b.velocity) - (a.velocity + (a.pickFrequency ?? a.velocity))
  );

  const remaining = [...locations];
  const aisleLoad = new Map();
  const placedByAisle = new Map(); // aisle -> Set<skuId>
  const assignments = [];
  // Tracked separately from simply running out of locations (which is
  // normal, expected truncation when there are more SKUs than locations,
  // same as before this pass) -- this only counts SKUs that had locations
  // available but none of them were constraint-eligible.
  let constraintExcludedCount = 0;

  for (const sku of prioritized) {
    if (remaining.length === 0) break;
    const pickFrequency = sku.pickFrequency ?? sku.velocity;
    const weight = sku.weight ?? 1;
    const volume = sku.volume ?? 1;
    const handlingFactor = 1 + (weight / maxWeightVal) * 0.5;
    const skuAffinity = affinity.get(sku.id);
    const currentLoc = sku.currentLocation ? locationById.get(sku.currentLocation) : null;

    let bestIdx = -1;
    let bestCost = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const loc = remaining[i];
      if (!isEligible(sku, loc)) continue;

      const distanceTerm = (sku.velocity / maxVelocity) * (loc.distance / maxDistance);
      const laborTerm = (pickFrequency / maxPickFrequency) * (loc.distance / maxDistance) * handlingFactor;
      const congestionTerm = (aisleLoad.get(loc.aisle) || 0) / totalVelocity;
      const replenishmentTerm = (pickFrequency / maxPickFrequency) * (loc.distance / maxDistance);
      const spaceTerm = loc.capacity != null ? Math.max(0, (loc.capacity - volume) / loc.capacity) : 0;
      const stabilityTerm =
        currentLoc && currentLoc.id !== loc.id ? Math.abs(loc.distance - currentLoc.distance) / maxDistance : 0;

      let affinityTerm = 0;
      if (skuAffinity) {
        const neighbors = placedByAisle.get(loc.aisle);
        if (neighbors) {
          for (const partnerId of neighbors) affinityTerm += (skuAffinity.get(partnerId) || 0) / maxAffinityCount;
        }
      }

      const cost =
        weights.distance * distanceTerm +
        weights.laborTime * laborTerm +
        weights.congestion * congestionTerm +
        weights.replenishment * replenishmentTerm +
        weights.spaceFit * spaceTerm +
        weights.slotStability * stabilityTerm -
        0.5 * affinityTerm; // affinity is always-on when historical order data exists, not a user-facing slider

      if (cost < bestCost) {
        bestCost = cost;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) {
      constraintExcludedCount++;
      continue;
    }
    const loc = remaining[bestIdx];
    remaining.splice(bestIdx, 1);
    aisleLoad.set(loc.aisle, (aisleLoad.get(loc.aisle) || 0) + sku.velocity);
    if (!placedByAisle.has(loc.aisle)) placedByAisle.set(loc.aisle, new Set());
    placedByAisle.get(loc.aisle).add(sku.id);
    assignments.push({ sku: sku.id, velocity: sku.velocity, location: loc.id, distance: loc.distance });
  }

  const optimizedCost = assignments.reduce((sum, a) => sum + a.velocity * a.distance, 0);
  const improvementPct = baselineCost > 0 ? ((baselineCost - optimizedCost) / baselineCost) * 100 : 0;

  return {
    baselineCost,
    optimizedCost,
    improvementPct,
    assignments: [...assignments].sort((a, b) => b.velocity - a.velocity),
    baselineAssignments,
    n: assignments.length,
    excludedCount: constraintExcludedCount,
    weights,
  };
}

export function runOptimization(skus, locations, options = {}) {
  const weights = { ...DEFAULT_WEIGHTS, ...(options.weights || {}) };
  const affinity = options.affinity || new Map();

  if (isDefaultScenario(skus, locations, weights, affinity)) {
    return legacyOptimization(skus, locations);
  }
  return weightedOptimization(skus, locations, weights, affinity);
}
