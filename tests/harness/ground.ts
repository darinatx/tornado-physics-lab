/** The ground's road drawing for tests: the shader's own text, run without a graphics card (glsl.ts). */
import { StreetLayer } from "../../src/render/streets";
import { tileRoads, TownRoads } from "../../src/render/townRoads";
import type { RoadNet } from "../../src/core/terrain/roads";
import { glsl } from "./glsl";

/** A pixel's two sides on the ground. */
export type Foot = [[number, number], [number, number]];

/** What the shader draws of a tile's roads (its first corner at 0, 0) in a pixel at (x, z): color, and how much of the pixel. */
export function roadPicture(net: RoadNet): (x: number, z: number, foot: Foot) => number[] {
  const tables = { tileTable: { w: 1, data: new Float32Array(0) }, tileRows: { w: 1, data: new Float32Array(0) } };
  const roads = new TownRoads({ x0: 0, z0: 0, n: 1 }, (tex, x, y, w, _h, data) => {
    const { width } = tex.image as { width: number };
    const t = tex === roads.uniforms.tileTable.value ? tables.tileTable : tables.tileRows;
    t.w = width;
    if (t.data.length < 4 * (y * width + x) + data.length) t.data = Float32Array.from({ length: 4 * (y * width + x) + data.length }, (_, k) => t.data[k] ?? 0);
    for (let k = 0; k < data.length / 4; k++) t.data.set(data.subarray(4 * k, 4 * k + 4), 4 * ((y + Math.floor(k / w)) * width + x + (k % w)));
  });
  roads.put(0, 0, tileRoads(net, 0, 0));
  const shader = glsl(StreetLayer.glslHead + TownRoads.glslHead, {
    values: { tileTable: "tileTable" as never, tileRows: "tileRows" as never, tileGrid: [0, 0, 1], streetGrid: [0, 0, 1, 1], streetSize: [1, 1, 1, 0], streetLot: 1, streetPark: [0, 0, 0, 0], streetArms: 0, streetDrives: 0, streetStalls: 0 },
    texelFetch: (t, [x, y]) => { const { w, data } = tables[t as never as "tileRows"]; const k = 4 * (y! * w + x!); return [...data.subarray(k, k + 4)]; },
  });
  return (x: number, z: number, foot: Foot) => shader("tileSurface", [x, z], foot, 0) as number[];
}

/** A pixel's two sides on the ground, `h` m below the eye and `far` m ahead of it along `way` (rad from +x), in a picture of 1080 lines. */
export function seen(h: number, far: number, way: number): Foot {
  const a = ((50 * Math.PI) / 180) / 1080;
  const [c, s] = [Math.cos(way), Math.sin(way)];
  const [side, long] = [a * Math.hypot(h, far), (a * (h * h + far * far)) / h];
  return [[-side * s, side * c], [long * c, long * s]];
}
