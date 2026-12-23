/** What the inspector says of a power pole and a vehicle (Spec 07 v1.30, INST-25, Spec 23). */
import { VEHICLES } from "../config/vehicles";
import { indicatorName } from "../core/blocks/rating";
import { poleEstimate } from "../core/poles/rating";
import { brokenWindows, SIDES, windowCount } from "../core/vehicles/crush";
import { POLE_DOD_COLORS } from "../render/poles";
import { FATE_COLORS } from "../render/vehicles";
import type { PoleStand } from "../sim/poles";
import { vehicleFate } from "../sim/vehicles";
import type { VehicleFate, VehicleSpec, VehicleYard } from "../sim/vehicles";

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const WHOLE = "#c3ccd6";
const row = (label: string, text: string) => `<div class="p-row"><b>${label}</b> ${text}</div>`;

const BY = { wind: "the wind on it and its wires", row: "the wind, with a broken neighbor hanging on its wires", tree: "a tree that fell across its wires", debris: "flying debris that hit its wires" } as const;

/** A pole's card. `nowMph`: the wind at its wires now. */
export function poleCard(stand: PoleStand, i: number, nowMph: number): string {
  const p = stand.specs[i]!;
  const s = stand.states[i]!;
  const e = poleEstimate(s.dod);
  const ef = (n: number | null) => (n === null ? "below EF0" : `EF${n}`);
  const lines = [
    `<div class="p-ef" style="color:${s.dod ? hex(POLE_DOD_COLORS[s.dod]!) : WHOLE}">${s.dod ? `DOD ${s.dod}` : "Intact"} <span>${s.dod ? e.text : "Power pole"}</span></div>`,
    row("Survey estimate", s.dod ? `${ef(e.ef)} · ${e.mph} mph <span class="p-dim">(DOD range ${ef(e.low)}–${ef(e.high)})</span>` : "No damage"),
    row("Power pole", `#${p.id} · 40 ft class ${p.cls} pine, ${Math.round(p.age)} years old${p.decayed ? `, decayed: ${Math.round(100 * p.decayed)}% of its strength gone` : ""}`),
    row("Rated on", indicatorName(24)),
  ];
  if (s.dod < 4) lines.push(row("Wind at the wires", `peak ${Math.round(s.peak)} mph · now ${Math.round(nowMph)} mph`));
  if (s.lean > 0) lines.push(row("Leans", `${Math.round((s.lean * 180) / Math.PI)}°: the soil gave way`));
  if (s.dod >= 4) lines.push(row("Broke", `at ${Math.round(s.brokenAt)} s, in ${Math.round(s.mph)} mph at the wires, by ${BY[s.by]}`));
  return lines.join("");
}

const PLACE: Record<VehicleSpec["place"], string> = { garage: "in a garage", driveway: "on a driveway", curb: "at the curb", stall: "in a parking stall", dock: "at a loading dock", lane: "along a lane" };
const FATE: Record<VehicleFate, string> = { parked: "Where it was parked", shifted: "Shifted", moved: "Moved", tipped: "Rolled over", lofted: "Carried through the air" };

export function vehicleCard(yard: VehicleYard, i: number): string {
  const v = yard.specs[i]!;
  const s = yard.states[i]!;
  const fate = vehicleFate(s);
  const def = VEHICLES[v.kind];
  const lines = [
    `<div class="p-ef" style="color:${fate === "parked" ? WHOLE : hex(FATE_COLORS[fate])}">${def.label} <span>${FATE[fate]}${s.moving ? ", moving now" : ""}</span></div>`,
    row("Vehicle", `#${v.id} · ${def.mass.toLocaleString("en-US")} kg · parked ${PLACE[v.place]}`),
  ];
  if (s.time < Infinity) {
    lines.push(row("First moved", `at ${Math.round(s.time)} s, ${s.mph > 0 ? `in ${Math.round(s.mph)} mph on it` : "when something hit it"}`));
    lines.push(row("Went", `${s.moved < 10 ? s.moved.toFixed(1) : Math.round(s.moved)} m from its place${s.rise > 0.5 ? `, up to ${s.rise.toFixed(1)} m off the ground` : ""}`));
  }
  const dents = s.dents.flatMap((d, k) => (d >= 0.01 ? [`${SIDES[k]} ${Math.round(d * 100)} cm`] : []));
  if (dents.length) lines.push(row("Pushed in", dents.join(", ")));
  const broken = brokenWindows(v.kind, v.id, s.dents, s.dentAt).toString(2).replace(/0/g, "").length;
  if (broken) lines.push(row("Windows broken", `${broken} of ${windowCount(v.kind)}`));
  return lines.join("");
}
