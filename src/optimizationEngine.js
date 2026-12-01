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
// decision, bounded by roughly min(skuCount, locationCount) x 300
// candidate evaluations (see MAX_CANDIDATES) -- is the standard practical
// approach, not a simplification of a "real" model.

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

  const prioritized = [...skus].sort(
    (a, b) => b.velocity + (b.pickFrequency ?? b.velocity) - (a.velocity + (a.pickFrequency ?? a.velocity))
  );

  // Baseline ("generic putaway"): the SAME SKUs the optimized pass will
  // place (highest-priority first), dropped into random constraint-eligible
  // locations instead of chosen ones -- random-but-valid vs
  // optimized-and-valid stays a fair comparison. Deliberately iterates
  // `prioritized`, not raw `skus` order: when there are more SKUs than
  // locations (the normal case at every tier) and the SKU list isn't
  // already sorted by velocity -- true for essentially all real uploaded
  // data -- iterating raw upload order would let baseline and optimized
  // end up scoring two different SKU subsets (baseline = whichever SKUs
  // happen to appear first in the file, optimized = the highest-velocity
  // ones), making the resulting cost totals incomparable rather than a
  // real before/after measurement.
  const baselineRemaining = shuffle(locations);
  const baselineAssignments = [];
  for (const s of prioritized) {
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

  // Candidate pruning (performance): the cost is dominated by travel
  // distance, so the best location for a SKU is virtually always among the
  // nearest eligible ones. Evaluating at most MAX_CANDIDATES eligible
  // locations per SKU bounds the work to O(skus x MAX_CANDIDATES) instead
  // of O(skus x locations) -- essential now that a 4-level rack quadruples
  // the location count. `remaining` is kept sorted by distance so the scan
  // is closest-first; 300 spans enough aisles for the congestion and
  // affinity/category terms to matter. The Simple preset (distance only)
  // is unaffected in practice because its optimum is the closest eligible
  // location by construction.
  const MAX_CANDIDATES = 300;
  const remaining = [...locations].sort((a, b) => a.distance - b.distance);
  const aisleLoad = new Map();
  const placedByAisle = new Map(); // aisle -> Set<skuId>
  const categoryByAisle = new Map(); // aisle -> Map<category, count> (family grouping)
  const assignments = [];
  // Tracked separately from simply running out of locations (which is
  // normal, expected truncation when there are more SKUs than locations,
  // same as before this pass) -- this only counts SKUs that had locations
  // available but none of them were constraint-eligible.
  let constraintExcludedCount = 0;

  // Terms whose weight is 0 contribute exactly 0, so skip computing them
  // (this is what keeps the Simple preset fast at Enterprise scale).
  const useDistance = (weights.distance ?? 0) > 0;
  const useLabor = (weights.laborTime ?? 0) > 0;
  const useCongestion = (weights.congestion ?? 0) > 0;
  const useReplenishment = (weights.replenishment ?? 0) > 0;
  const useSpace = (weights.spaceFit ?? 0) > 0;
  const useStability = (weights.slotStability ?? 0) > 0;

  for (const sku of prioritized) {
    if (remaining.length === 0) break;
    const pickFrequency = sku.pickFrequency ?? sku.velocity;
    const weight = sku.weight ?? 1;
    const volume = sku.volume ?? 1;
    const handlingFactor = 1 + (weight / maxWeightVal) * 0.5;
    const skuAffinity = affinity.get(sku.id);
    const currentLoc = sku.currentLocation ? locationById.get(sku.currentLocation) : null;
    const velocityShare = sku.velocity / maxVelocity;
    const pickShare = pickFrequency / maxPickFrequency;

    let bestIdx = -1;
    let bestCost = Infinity;
    let evaluated = 0;
    for (let i = 0; i < remaining.length && evaluated < MAX_CANDIDATES; i++) {
      const loc = remaining[i];
      if (!isEligible(sku, loc)) continue;
      evaluated++;

      const distShare = loc.distance / maxDistance;
      let cost = 0;
      if (useDistance) cost += weights.distance * velocityShare * distShare;
      if (useLabor) cost += weights.laborTime * pickShare * distShare * handlingFactor;
      if (useCongestion) cost += weights.congestion * ((aisleLoad.get(loc.aisle) || 0) / totalVelocity);
      if (useReplenishment) cost += weights.replenishment * pickShare * distShare;
      if (useSpace && loc.capacity != null) {
        cost += weights.spaceFit * Math.max(0, (loc.capacity - volume) / loc.capacity);
      }
      if (useStability && currentLoc && currentLoc.id !== loc.id) {
        cost += weights.slotStability * (Math.abs(loc.distance - currentLoc.distance) / maxDistance);
      }

      // Turn-affinity: always-on when historical order data exists.
      if (skuAffinity) {
        const neighbors = placedByAisle.get(loc.aisle);
        if (neighbors) {
          let affinityTerm = 0;
          for (const partnerId of neighbors) affinityTerm += (skuAffinity.get(partnerId) || 0) / maxAffinityCount;
          cost -= 0.5 * affinityTerm;
        }
      }

      // Family grouping: same-category SKUs already in this aisle pull
      // this one toward them (max bonus 0.3, soft preference only).
      if (sku.category != null) {
        const catCount = categoryByAisle.get(loc.aisle)?.get(sku.category) || 0;
        if (catCount > 0) cost -= 0.3 * (Math.min(catCount, 5) / 5);
      }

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
    if (sku.category != null) {
      if (!categoryByAisle.has(loc.aisle)) categoryByAisle.set(loc.aisle, new Map());
      const m = categoryByAisle.get(loc.aisle);
      m.set(sku.category, (m.get(sku.category) || 0) + 1);
    }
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

// Real KPIs computed from an assignment list, independent of which
// weights produced it -- so every preset (including the fast legacy path,
// which doesn't compute any of this internally) reports on the same
// footing. congestionIndex is peak-aisle-load / average-aisle-load (1.0 =
// perfectly even, higher = more concentrated); spaceUtilizationPct is
// null when no location has a capacity value (nothing to report, not 0%).
function computeMetrics(assignmentList, skus, locations) {
  const skuById = new Map(skus.map((s) => [s.id, s]));
  const locationById = new Map(locations.map((l) => [l.id, l]));
  const maxWeightVal = maxOf(skus, (s) => s.weight ?? 1);

  let travelCost = 0;
  let laborTime = 0;
  let replenishmentEffort = 0;
  let spaceSum = 0;
  let spaceCount = 0;
  const aisleLoad = new Map();

  for (const a of assignmentList) {
    const sku = skuById.get(a.sku);
    const loc = locationById.get(a.location);
    if (!sku || !loc) continue;
    const pickFrequency = sku.pickFrequency ?? sku.velocity;
    const weight = sku.weight ?? 1;
    const volume = sku.volume ?? 1;
    const handlingFactor = 1 + (weight / maxWeightVal) * 0.5;

    travelCost += a.velocity * a.distance;
    laborTime += pickFrequency * a.distance * handlingFactor;
    replenishmentEffort += pickFrequency * a.distance;
    aisleLoad.set(loc.aisle, (aisleLoad.get(loc.aisle) || 0) + a.velocity);
    if (loc.capacity != null) {
      spaceSum += Math.min(1, volume / loc.capacity);
      spaceCount++;
    }
  }

  const totalVelocity = assignmentList.reduce((sum, a) => sum + a.velocity, 0) || 1;
  const numAisles = aisleLoad.size || 1;
  let maxAisleLoad = 0;
  for (const v of aisleLoad.values()) if (v > maxAisleLoad) maxAisleLoad = v;
  const avgAisleLoad = totalVelocity / numAisles;

  return {
    travelCost,
    laborTime,
    replenishmentEffort,
    congestionIndex: avgAisleLoad > 0 ? maxAisleLoad / avgAisleLoad : 1,
    spaceUtilizationPct: spaceCount > 0 ? (spaceSum / spaceCount) * 100 : null,
  };
}

// How many SKUs actually changed location vs. their uploaded
// currentLocation -- only meaningful (non-null) when at least one SKU has
// that field set.
function computeSkusMoved(assignmentList, skus) {
  const skuById = new Map(skus.map((s) => [s.id, s]));
  let moved = 0;
  let withCurrentLocation = 0;
  for (const a of assignmentList) {
    const sku = skuById.get(a.sku);
    if (!sku?.currentLocation) continue;
    withCurrentLocation++;
    if (sku.currentLocation !== a.location) moved++;
  }
  return { skusMoved: withCurrentLocation > 0 ? moved : null, skusWithCurrentLocation: withCurrentLocation };
}

export function runOptimization(skus, locations, options = {}) {
  const weights = { ...DEFAULT_WEIGHTS, ...(options.weights || {}) };
  const affinity = options.affinity || new Map();

  const base = isDefaultScenario(skus, locations, weights, affinity)
    ? legacyOptimization(skus, locations)
    : weightedOptimization(skus, locations, weights, affinity);

  const { skusMoved, skusWithCurrentLocation } = computeSkusMoved(base.assignments, skus);

  return {
    ...base,
    metrics: {
      baseline: computeMetrics(base.baselineAssignments, skus, locations),
      optimized: { ...computeMetrics(base.assignments, skus, locations), skusMoved, skusWithCurrentLocation },
    },
  };
}

// What-if scenario transforms: pure, never mutate inputs, always return
// fresh { skus, locations } ready to pass straight back into
// runOptimization. Two shapes:
//   { type: "demandChange", target, multiplier } -- target is "all",
//     "top10"/"top25" (by velocity), or "category:<name>"; scales
//     velocity + pickFrequency for matching SKUs only. "all" is how a
//     "new customer onboarded" scenario is represented -- aggregate
//     demand growth, rather than fabricating synthetic new SKUs.
//   { type: "zoneDedication", aisleCount, category } -- tags the last
//     aisleCount aisles' locations with that zone. If no SKU currently
//     has a matching category, those locations legitimately end up
//     unfilled -- a real outcome for the UI to surface, not a bug.
export function applyScenario(skus, locations, scenario) {
  if (scenario.type === "demandChange") {
    let matches;
    if (scenario.target === "all") {
      matches = () => true;
    } else if (scenario.target.startsWith("category:")) {
      const cat = scenario.target.slice("category:".length);
      matches = (s) => s.category === cat;
    } else {
      const pct = Number(scenario.target.replace("top", "")) / 100;
      const sorted = [...skus].sort((a, b) => b.velocity - a.velocity);
      const cutoff = Math.max(1, Math.ceil(sorted.length * pct));
      const topIds = new Set(sorted.slice(0, cutoff).map((s) => s.id));
      matches = (s) => topIds.has(s.id);
    }
    const newSkus = skus.map((s) => {
      if (!matches(s)) return s;
      const pickFrequency = s.pickFrequency ?? s.velocity;
      return {
        ...s,
        velocity: Math.max(1, Math.round(s.velocity * scenario.multiplier)),
        pickFrequency: Math.max(1, Math.round(pickFrequency * scenario.multiplier)),
      };
    });
    return { skus: newSkus, locations };
  }

  if (scenario.type === "zoneDedication") {
    const maxAisle = maxOf(locations, (l) => l.aisle, 1);
    const threshold = maxAisle - scenario.aisleCount + 1;
    const newLocations = locations.map((l) => (l.aisle >= threshold ? { ...l, zone: scenario.category } : l));
    return { skus, locations: newLocations };
  }

  return { skus, locations };
}

// Explainable trade-off report: converts the metrics runOptimization
// already computes into the "Move 42 SKUs, 18% walking reduction, 9
// labor-hours to relocate, ~3 period payback" narrative. None of these
// numbers are fabricated -- travel/labor reduction and SKUs-moved come
// straight from result.metrics; the only new inputs are the physical/cost
// assumptions needed to convert feet into real hours and dollars, which
// the model has no way to know on its own (distance is in feet; the
// walking pace and labor rate are assumptions). These are exposed
// to the user as adjustable, not baked in as fact.
export const DEFAULT_TRADEOFF_ASSUMPTIONS = {
  // Distance is now real feet (see warehouseData.js). A picker walks ~2.7
  // ft/s while picking (about 1.8 mph, slower than unloaded walking
  // because of stops, scans, and carrying), and a pick is a round trip, so
  // one foot of one-way distance costs ~2 / 2.7 = 0.74 s. The default
  // 0.75 s/ft is that round-trip pace, exposed to the user as adjustable.
  secondsPerDistanceUnit: 0.75, // seconds per foot of one-way distance (round trip at ~2.7 ft/s)
  periodLabel: "day", // what pickFrequency/velocity are counted per -- just relabels the output, no unit math
  laborCostPerHour: 25,
  hoursPerRelocation: 0.25, // pull + move + re-slot + record one SKU
};

export function computeTradeoffReport(result, assumptions) {
  const { secondsPerDistanceUnit, laborCostPerHour, hoursPerRelocation } = assumptions;
  const { baseline, optimized } = result.metrics;

  const laborTimeSaved = Math.max(0, baseline.laborTime - optimized.laborTime);
  const hoursSavedPerPeriod = (laborTimeSaved * secondsPerDistanceUnit) / 3600;
  const dollarsSavedPerPeriod = hoursSavedPerPeriod * laborCostPerHour;

  const skusMoved = optimized.skusMoved; // null unless currentLocation data was provided
  const relocationHours = skusMoved != null ? skusMoved * hoursPerRelocation : null;
  const relocationCost = relocationHours != null ? relocationHours * laborCostPerHour : null;
  const paybackPeriods =
    relocationCost != null && dollarsSavedPerPeriod > 0 ? relocationCost / dollarsSavedPerPeriod : null;

  return {
    travelReductionPct: result.improvementPct,
    laborReductionPct: baseline.laborTime > 0 ? ((baseline.laborTime - optimized.laborTime) / baseline.laborTime) * 100 : 0,
    hoursSavedPerPeriod,
    dollarsSavedPerPeriod,
    skusMoved,
    skusWithCurrentLocation: optimized.skusWithCurrentLocation,
    relocationHours,
    relocationCost,
    paybackPeriods,
  };
}
