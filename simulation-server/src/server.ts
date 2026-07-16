import express from "express";
import cors from "cors";
import { runSimulation } from "./engine.js";
import type { SimulationInput } from "./types.js";

const app = express();
app.use(express.json({ limit: "5mb" }));

// Same CORS lesson as the contact-owner Supabase Edge Function earlier in
// this project: an explicit allow-list, not a wildcard, since this serves
// a specific known frontend rather than the public internet.
const ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "https://slotting-app-cyan.vercel.app",
];
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
      callback(new Error("Not allowed by CORS"));
    },
  })
);

app.get("/", (_req, res) => {
  res.json({ status: "ok", service: "slotting-simulation-server" });
});

function isValidInput(body: unknown): body is SimulationInput {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return (
    Array.isArray(b.locations) &&
    Array.isArray(b.assignments) &&
    typeof b.shift === "object" &&
    typeof b.replenishment === "object" &&
    typeof b.orderArrival === "object"
  );
}

app.post("/simulate", (req, res) => {
  if (!isValidInput(req.body)) {
    res.status(400).json({ error: "Invalid simulation input" });
    return;
  }
  try {
    const result = runSimulation(req.body);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Simulation failed", details: String(err) });
  }
});

const port = Number(process.env.PORT) || 8787;
app.listen(port, () => {
  console.log(`simulation-server listening on port ${port}`);
});
