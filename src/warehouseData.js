// Realistic warehouse data model — the sample dataset behind the simulator.
//
// This replaces the old abstract generators (generic "SKU-00001" items on a
// flat aisle x bin grid with unit-less distances). The sample data is now a
// REALISTIC MODEL of a standard fulfillment center, built from published
// warehouse-design practice — not real data from any specific company and
// not Amazon internal data. The assumptions are documented below and in the
// README so nothing here is presented as measured fact.
//
// GEOMETRY (standard single-deep selective rack, wide-aisle layout)
// - A bay (one pick face along a rack) is 8 ft wide.
// - A rack row plus its pick aisle is 20 ft of building width (8 ft rack +
//   12 ft aisle lane, wide enough for a forklift and a picker to pass).
// - Racks are 4 levels tall: L1 floor (0-2 ft), L2 (2-5 ft) and L3 (5-8 ft)
//   are the ergonomic "golden zone" (waist-to-shoulder height), L4 (8-12 ft)
//   is the top level, reached by ladder / order picker.
// - Dock doors sit on the front wall, evenly spaced. A picker starts at the
//   nearest door, walks the front cross-aisle to the target aisle, then down
//   the aisle to the target bay.
// - distance (ft) is the one-way travel from the nearest dock door to the
//   pick face, PLUS a level-access allowance expressed in equivalent feet
//   (see LEVEL_SPECS.accessFt). travelFt is the pure horizontal part, kept
//   for display. The optimizer works on `distance`, so fast movers feel the
//   level penalty most — which is exactly how golden-zone slotting behaves.
// - Level weight/volume caps are the hard constraints that put heavy and
//   bulky items low: the floor level holds the most, the top level the
//   least. The optimizer enforces them (see optimizationEngine.js
//   isEligible), so a 35 lb TV can never be assigned to the top level.
//
// DEMAND
// - Velocity is picks per day, Zipf-distributed (a small share of SKUs
//   drives most picks — the same skew seen in public retail datasets such
//   as Instacart Market Basket, M5 / Walmart, and UCI Online Retail).
// - Velocities are normalized so total picks/day = ordersPerDay x
//   AVG_LINES_PER_ORDER (2.5 lines per order, a typical e-commerce figure).
// - ABC class is assigned by rank: A = the fastest 20% of SKUs,
//   B = the next 30%, C = the slowest 50% (the classic cut). The volume
//   share each class actually drives is computed from the data.
//
// WALKING SPEED (used by the trade-off report, optimizationEngine.js)
// - Picker pace while picking is ~2.7 ft/s (about 1.8 mph, slower than
//   unloaded walking because of stops, scans, and carrying). A pick is a
//   round trip, so one foot of one-way distance costs ~0.74 s. The default
//   secondsPerDistanceUnit is 0.75 s/ft.

import { seededRandom } from "./optimizationEngine.js";

export const BAY_WIDTH_FT = 8;
export const AISLE_PITCH_FT = 20; // 8 ft rack + 12 ft pick aisle
export const RACK_LEVELS = 4;
export const AVG_LINES_PER_ORDER = 2.5;

// Level specs: height band, max unit weight, pick-slot volume, and the
// vertical-access allowance in equivalent feet (added to travel distance).
// Golden zone (L2-L3) adds nothing; floor level costs a bend/squat, top
// level costs a ladder / order-picker trip.
export const LEVEL_SPECS = {
  1: { label: "L1 · Floor", heightFt: "0–2 ft", maxWeightLb: 500, capacityCuFt: 6, accessFt: 15 },
  2: { label: "L2 · Golden zone", heightFt: "2–5 ft", maxWeightLb: 100, capacityCuFt: 5, accessFt: 0 },
  3: { label: "L3 · Golden zone", heightFt: "5–8 ft", maxWeightLb: 40, capacityCuFt: 4, accessFt: 0 },
  4: { label: "L4 · Top", heightFt: "8–12 ft", maxWeightLb: 15, capacityCuFt: 3, accessFt: 55 },
};

export const GOLDEN_ZONE_LEVELS = [2, 3];

// PICK_FACE_DEPTH_FT is the fixed allowance for stepping into the pick
// face and reaching the product once the picker is at the bay.
export const PICK_FACE_DEPTH_FT = 3;

// ---------------------------------------------------------------------------
// SKU catalog — plausible e-commerce / fulfillment-center items.
//
// Each archetype: name, category, unit dimensions in inches, unit weight in
// lb, pick-face stock volume in cu ft (the space this SKU's home location
// holds — a case / stack, not a single unit), a demand weight (10 = everyday
// fast mover, 4 = slow / bulky / seasonal), and a few variants so the
// generator can mint many distinct SKUs from one archetype. Demand weights
// are the author's judgment about relative popularity, not measured sales.
// ---------------------------------------------------------------------------

const CATEGORIES = {
  ELEC: "Consumer Electronics",
  APRL: "Apparel",
  HOME: "Home Goods",
  HLTH: "Health & Beauty",
  SPRT: "Sports & Outdoors",
  TOYS: "Toys & Games",
  GROC: "Grocery / Pantry",
  OFFC: "Office Supplies",
  PETS: "Pet Supplies",
  AUTO: "Automotive",
};

export const CATEGORY_LABELS = CATEGORIES;

// [name, categoryKey, L, W, H (in), weightLb, slotVolumeCuFt, demand 1-10, variants]
const CATALOG = [
  ["Wireless Bluetooth Earbuds", "ELEC", 4, 3, 2, 0.2, 0.4, 10, ["Black", "White", "Navy", "Rose"]],
  ["USB-C Fast Charging Cable 6 ft", "ELEC", 7, 5, 1, 0.3, 0.4, 10, ["Black", "White", "Braided Nylon"]],
  ["Cotton Crew T-Shirt", "APRL", 12, 9, 1, 0.5, 1.2, 10, ["Black / M", "Navy / L", "Heather Grey / S", "White / XL", "Charcoal / M"]],
  ["Ceramic Coffee Mug 11 oz", "HOME", 5, 4, 4, 1.0, 0.8, 9, ["White", "Matte Black", "Sage", "Terracotta"]],
  ["Coffee Beans 2 lb Bag", "GROC", 10, 7, 4, 2.2, 0.9, 9, ["Medium Roast", "Dark Roast", "Decaf"]],
  ["Bottled Water 24-Pack", "GROC", 15, 10, 9, 25, 1.0, 9, ["16.9 oz bottles", "8 oz bottles"]],
  ["Shampoo 16 oz", "HLTH", 3, 3, 8, 1.2, 0.6, 9, ["Moisturizing", "Volumizing", "Color-Safe"]],
  ["Water Bottle 32 oz Insulated", "SPRT", 4, 4, 11, 1.0, 0.7, 9, ["Black", "Teal", "White"]],
  ["Phone Case", "ELEC", 7, 4, 1, 0.2, 0.3, 9, ["Clear", "Black", "Navy"]],
  ["Ballpoint Pens 12-Pack", "OFFC", 7, 3, 2, 0.8, 0.5, 8, ["Black Ink", "Blue Ink", "Assorted"]],
  ["Notebook A5 Ruled", "OFFC", 9, 6, 1, 0.7, 0.6, 8, ["Black", "Kraft", "Blue"]],
  ["Printer Paper Ream 500 Sheets", "OFFC", 12, 9, 2, 5.0, 0.9, 8, ["Letter", "Legal"]],
  ["Vitamin D3 100 ct", "HLTH", 3, 3, 4, 0.5, 0.4, 8, ["1000 IU", "5000 IU"]],
  ["Face Moisturizer 1.7 oz", "HLTH", 3, 3, 5, 0.6, 0.4, 8, ["Fragrance-Free", "SPF 30"]],
  ["Hoodie Fleece", "APRL", 14, 11, 3, 1.5, 1.6, 8, ["Black / M", "Grey / L", "Navy / XL"]],
  ["Running Shoes", "APRL", 13, 9, 5, 2.0, 1.8, 8, ["Black / 9", "White / 10", "Blue / 11"]],
  ["Olive Oil 1 L", "GROC", 4, 4, 11, 2.5, 0.6, 8, ["Extra Virgin", "Light"]],
  ["Canned Soup 12-Pack", "GROC", 12, 9, 5, 10, 1.1, 8, ["Tomato", "Chicken Noodle", "Vegetable"]],
  ["Dog Food 15 lb Bag", "PETS", 16, 12, 6, 15.5, 1.4, 8, ["Chicken", "Lamb", "Salmon"]],
  ["Wireless Mouse", "ELEC", 5, 3, 2, 0.3, 0.4, 8, ["Black", "White"]],
  ["Throw Pillow 18 in", "HOME", 18, 18, 6, 1.5, 1.8, 7, ["Ivory", "Sage", "Charcoal"]],
  ["Bath Towel Set", "HOME", 14, 10, 4, 2.5, 1.2, 7, ["White", "Grey", "Navy"]],
  ["Sunscreen SPF 50", "HLTH", 3, 2, 6, 0.7, 0.4, 7, ["Lotion", "Spray"]],
  ["Yoga Mat 6 mm", "SPRT", 26, 7, 7, 2.5, 1.1, 7, ["Purple", "Teal", "Black"]],
  ["Building Blocks Set", "TOYS", 14, 10, 8, 4.0, 1.6, 7, ["100 pc", "250 pc"]],
  ["Rice 10 lb Bag", "GROC", 14, 9, 4, 10.5, 1.0, 7, ["Jasmine", "Basmati", "Long Grain"]],
  ["Cat Litter 28 lb", "PETS", 18, 12, 10, 28, 1.5, 7, ["Clumping", "Non-Clumping"]],
  ["Car Phone Mount", "AUTO", 5, 4, 3, 0.5, 0.4, 7, ["Vent Mount", "Dash Mount"]],
  ["Mechanical Keyboard", "ELEC", 18, 6, 2, 2.8, 1.0, 7, ["Blue Switches", "Brown Switches", "Red Switches"]],
  ["Jeans Slim Fit", "APRL", 14, 10, 2, 1.8, 1.3, 7, ["Indigo / 32", "Black / 34", "Stonewash / 30"]],
  ["Bluetooth Speaker", "ELEC", 8, 3, 3, 1.2, 0.7, 7, ["Black", "Blue"]],
  ["LED Desk Lamp", "HOME", 8, 6, 14, 2.2, 0.9, 6, ["Black", "White"]],
  ["Queen Sheet Set", "HOME", 14, 10, 4, 3.5, 1.3, 6, ["White", "Grey", "Sage"]],
  ["Electric Toothbrush", "HLTH", 4, 2, 9, 0.8, 0.5, 6, ["White", "Black"]],
  ["Resistance Bands Set", "SPRT", 8, 6, 3, 1.5, 0.6, 6, ["Light", "Medium", "Heavy"]],
  ["Board Game", "TOYS", 16, 12, 3, 3.0, 1.1, 6, ["Standard", "Deluxe"]],
  ["Plush Teddy Bear 18 in", "TOYS", 12, 9, 8, 1.5, 1.2, 6, ["Brown", "Cream"]],
  ["Puzzle 1000 pc", "TOYS", 12, 9, 2, 2.0, 0.7, 6, ["Landscape", "Cityscape"]],
  ["Baseball Cap", "APRL", 10, 8, 5, 0.4, 0.6, 6, ["Black", "Navy", "Khaki"]],
  ["Motor Oil 5W-30 5 qt", "AUTO", 10, 6, 12, 10, 1.0, 6, ["Conventional", "Full Synthetic"]],
  ["Laptop Stand Aluminum", "ELEC", 12, 9, 2, 2.5, 0.9, 6, ["Silver", "Space Grey"]],
  ["Dog Toy Rope", "PETS", 10, 4, 3, 0.8, 0.4, 6, ["Small", "Large"]],
  ["Storage Bin 27 gal", "HOME", 24, 18, 16, 8.0, 4.5, 5, ["Clear", "Grey"]],
  ["Winter Jacket", "APRL", 16, 12, 4, 3.0, 1.8, 5, ["Black / M", "Navy / L"]],
  ["Dumbbell 20 lb", "SPRT", 12, 6, 6, 20, 0.8, 5, ["Single", "Pair"]],
  ["RC Car 1:16", "TOYS", 14, 8, 6, 3.0, 1.1, 5, ["Red", "Blue"]],
  ["Monitor Arm Single", "OFFC", 16, 8, 4, 6.0, 1.0, 5, ["Black", "Silver"]],
  ["Desk Organizer", "OFFC", 12, 8, 5, 2.0, 0.9, 5, ["Bamboo", "Black Mesh"]],
  ["27 in Monitor", "ELEC", 24, 15, 3, 12, 2.6, 5, ["1080p", "1440p"]],
  ["Camping Tent 4-Person", "SPRT", 24, 10, 10, 12, 1.6, 4, ["Green", "Blue"]],
  ["55 in TV", "ELEC", 48, 28, 4, 35, 3.5, 4, ["4K LED", "4K QLED"]],
  ["Dumbbell Set 50 lb", "SPRT", 18, 8, 8, 50, 1.2, 4, ["Adjustable", "Fixed"]],
  ["5 gal Water Jug", "GROC", 12, 12, 20, 42, 1.3, 4, ["Spring", "Purified"]],
  ["Toolbox 20 in Steel", "AUTO", 20, 10, 10, 45, 1.8, 4, ["Red", "Black"]],
  ["Dog Food 40 lb Bag", "PETS", 20, 14, 8, 40, 1.9, 4, ["Chicken", "Beef"]],
];

function pad2(n) {
  return String(n).padStart(2, "0");
}

// ABC class by rank (the classic cut): A = the fastest 20% of SKUs,
// B = the next 30%, C = the slowest 50%. The volume share each class
// actually drives is computed from the data and shown in the UI — with a
// Zipf exponent of 1.0 the top 20% drive roughly three-quarters of picks,
// close to the classic 80/20 Pareto shape.
export function abcClassForRank(rankIndex, totalCount) {
  const frac = (rankIndex + 1) / Math.max(1, totalCount);
  if (frac <= 0.2) return "A";
  if (frac <= 0.5) return "B";
  return "C";
}

// Realistic SKU catalog: named products with dimensions, weight, category
// and an ABC velocity class — not generic "SKU-00001" placeholders.
// Velocities are picks per day, Zipf-distributed and normalized so the
// whole catalog totals ordersPerDay x AVG_LINES_PER_ORDER picks/day.
// Archetypes are ordered by demand (most popular first), so the fastest
// movers are the everyday items and the slowest are the big/bulky ones.
export function generateSkus(count, seed = 42, ordersPerDay = 180) {
  const rand = seededRandom(seed);
  // Highest-demand archetypes first so rank 1..N maps to the most popular
  // products; ties broken by a seeded shuffle so re-runs are stable.
  const archetypes = CATALOG.map((row, i) => ({ row, i }))
    .sort((a, b) => b.row[7] - a.row[7] || a.i - b.i);

  // Build (archetype, variant) pairs in demand order, cycling if the tier
  // needs more SKUs than distinct pairs exist.
  const pairs = [];
  let round = 0;
  while (pairs.length < count) {
    for (const { row } of archetypes) {
      if (pairs.length >= count) break;
      const variants = row[8];
      const variant = variants[(round + pairs.length) % variants.length];
      pairs.push({ row, variant, cycle: round });
    }
    round++;
  }

  // Zipf weights (exponent 1.0, pure Zipf's law), normalized to the real
  // daily pick volume. The top 20% of SKUs end up driving roughly
  // three-quarters of picks — the classic Pareto shape.
  const weights = pairs.map((_, i) => 1 / Math.pow(i + 1, 1.0));
  const weightSum = weights.reduce((s, w) => s + w, 0) || 1;
  const totalPicks = Math.max(1, ordersPerDay) * AVG_LINES_PER_ORDER;
  const velocities = weights.map((w) => Math.max(1, Math.round((w / weightSum) * totalPicks)));

  const seqByCategory = {};
  return pairs.map(({ row, variant, cycle }, i) => {
    const [name, catKey, lenIn, widIn, hgtIn, weightLb, slotVolumeCuFt] = row;
    seqByCategory[catKey] = (seqByCategory[catKey] || 0) + 1;
    const id = `${catKey}-${String(seqByCategory[catKey]).padStart(4, "0")}`;
    const fullName = cycle > 0 ? `${name} — ${variant} (v${cycle + 1})` : `${name} — ${variant}`;
    return {
      id,
      name: fullName,
      category: CATEGORIES[catKey],
      categoryKey: catKey,
      lengthIn: lenIn,
      widthIn: widIn,
      heightIn: hgtIn,
      weight: weightLb,
      volume: slotVolumeCuFt,
      velocity: velocities[i],
      pickFrequency: velocities[i],
      abcClass: abcClassForRank(i, pairs.length),
    };
  });
}

// Realistic warehouse layout in real feet.
//
// Aisles run perpendicular to the dock wall; bays run deeper into the
// building. Each (aisle, bay) has 4 rack levels. A location's address is
// Aisle-Bay-Level, e.g. "A03-B12-L2" — the same format a real WMS prints
// on a pick ticket. distance is the effective one-way travel in feet from
// the nearest dock door (horizontal travel + level-access allowance);
// travelFt is the horizontal part on its own. maxWeight / capacity are the
// hard per-level caps that keep heavy and bulky items low.
export function generateWarehouse(aisles, baysPerAisle, dockCount = 1) {
  const safeAisles = Math.max(1, Math.floor(aisles) || 1);
  const safeBays = Math.max(1, Math.floor(baysPerAisle) || 1);
  const safeDocks = Math.max(1, Math.floor(dockCount) || 1);

  const buildingWidthFt = safeAisles * AISLE_PITCH_FT;
  // Dock doors evenly spaced along the front wall; a picker starts at the
  // nearest one.
  const doorX = Array.from({ length: safeDocks }, (_, d) => ((d + 0.5) * buildingWidthFt) / safeDocks);

  const locations = [];
  for (let a = 1; a <= safeAisles; a++) {
    const aisleCenterX = (a - 0.5) * AISLE_PITCH_FT;
    const crossAisleFt = Math.min(...doorX.map((x) => Math.abs(aisleCenterX - x)));
    for (let b = 1; b <= safeBays; b++) {
      const bayDepthFt = (b - 0.5) * BAY_WIDTH_FT;
      const travelFt = Math.round((crossAisleFt + bayDepthFt + PICK_FACE_DEPTH_FT) * 10) / 10;
      for (let level = 1; level <= RACK_LEVELS; level++) {
        const spec = LEVEL_SPECS[level];
        locations.push({
          id: `A${pad2(a)}-B${pad2(b)}-L${level}`,
          aisle: a,
          bin: b,
          level,
          distance: Math.round((travelFt + spec.accessFt) * 10) / 10,
          travelFt,
          maxWeight: spec.maxWeightLb,
          capacity: spec.capacityCuFt,
        });
      }
    }
  }
  // Closest-first ordering: the optimizer's candidate scan reads in this
  // order, and it is the natural order for display.
  locations.sort((x, y) => x.distance - y.distance);
  return locations;
}

// One-line human summary of the layout geometry, for the UI and README.
export function layoutSummary(aisles, baysPerAisle, dockCount) {
  const locations = aisles * baysPerAisle * RACK_LEVELS;
  const footprintFt = aisles * AISLE_PITCH_FT;
  const depthFt = baysPerAisle * BAY_WIDTH_FT;
  return {
    locations,
    footprintFt,
    depthFt,
    rackHeightFt: 12,
    dockCount,
  };
}
