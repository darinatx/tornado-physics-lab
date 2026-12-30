/** A site's plan as a picture (SVG text), to look at layouts without the app. */
import type { Site } from "../../src/sim/towns/sites";
import type { VehicleSpec } from "../../src/sim/vehicles";
import { boxOfBlock, boxOfCar, boxOfPad, placesIn } from "./lots";
import type { Box } from "./lots";

const FILL = { asphalt: "#55585c", concrete: "#b9b6ae", gravel: "#a3977f", island: "#4f8a3f", pool: "#2f9fc4" } as const;
const poly = (b: Box, style: string) =>
  `<polygon points="${([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([i, j]) => `${(b.x + i * b.a * b.dx + j * b.b * b.dz).toFixed(2)},${(b.z + i * b.a * b.dz - j * b.b * b.dx).toFixed(2)}`).join(" ")}" ${style}/>`;
/** Sites laid out with yaw 0 at (0, 0), each in a frame of its own; so many beside each other. Their fronts are at the bottom. */
export function sitePlans(list: { name: string; site: Site; cars?: readonly VehicleSpec[] }[], across: number, cell = 190): string {
  const out: string[] = [];
  list.forEach(({ name, site: s, cars = [] }, k) => {
    const [x, y] = [(k % across) * cell + cell / 2, Math.floor(k / across) * cell + cell - 22];
    const g: string[] = [`<rect x="${-cell / 2 + 2}" y="-14" width="${cell - 4}" height="11" fill="#3b3d40"/>`, `<rect x="${-s.w / 2}" y="0" width="${s.w}" height="${s.d}" fill="#6fa45a"/>`];
    for (const w of s.ways) g.push(poly({ x: w.x, z: w.z - 3, dx: 1, dz: 0, a: w.half, b: 3 }, `fill="${FILL[w.lot ?? "concrete"]}"`));
    for (const kind of ["asphalt", "concrete", "gravel", "island", "pool"] as const) for (const p of s.pads.filter((q) => q.kind === kind)) g.push(poly(boxOfPad(p), `fill="${FILL[kind]}"${kind === "island" ? ` stroke="#ddd" stroke-width=".3"` : ""}`));
    for (const p of placesIn(s)) g.push(poly(p, `fill="none" stroke="#eee" stroke-width=".25"`));
    for (const c of cars) g.push(poly(boxOfCar(c), `fill="${c.kind === "trailer" ? "#f4f4f4" : c.kind === "bus" ? "#f0b323" : "#30507a"}"`));
    for (const b of s.blocks) {
      g.push(poly(boxOfBlock(b), `fill="${b.type === "apartments" ? "#a5743f" : b.type === "oldBrick" ? "#9c4f3d" : "#d8d2c4"}" stroke="#222" stroke-width=".4"`));
      const [fx, fz] = [b.x - (Math.sin(b.yaw) * b.depth) / 2, b.z - (Math.cos(b.yaw) * b.depth) / 2];
      g.push(poly({ x: fx, z: fz, dx: Math.cos(b.yaw), dz: -Math.sin(b.yaw), a: b.width * 0.45, b: 0.5 }, `fill="#1d3a66"`));
      g.push(`<text transform="translate(${b.x} ${b.z}) scale(1 -1)" font-size="6" text-anchor="middle" fill="#fff">${b.stories ?? 1}</text>`);
    }
    for (const t of s.trees) g.push(`<circle cx="${t.x}" cy="${t.z}" r="2.6" fill="#2d5b24"/>`);
    out.push(`<g transform="translate(${x} ${y}) scale(1 -1)">${g.join("")}</g><text x="${x}" y="${y + 20}" font-size="8" text-anchor="middle" font-family="sans-serif">${name}: ${s.w.toFixed(0)} × ${s.d.toFixed(0)} m</text>`);
  });
  const [W, H] = [across * cell, Math.ceil(list.length / across) * cell];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 2}" height="${H * 2}"><rect width="${W}" height="${H}" fill="#dfe6d8"/>${out.join("")}</svg>`;
}
