/**
 * Spec 20: the radar scope (UI): the scan's pixels, north-up, with a 10 km grid, the camera's
 * position and view direction, the radar's bearing and range from the storm, and the Structure
 * overlay (STORM-15). Moved from the storm POC (radar.ts); the drawing is turned north-up.
 */
import { bandPoint, PGRID, type StormState } from "../../core/storm";
import { RADAR_CENTER, RADAR_SPAN_KM, type RadarScan } from "../../core/radar/products";

/** Storm frame (km) → scope pixel, north-up (storm = R(rot)·world). */
export function scopeTransform(scan: Pick<RadarScan, "rot" | "W" | "H">): (x: number, y: number) => [number, number] {
  const km = RADAR_SPAN_KM / scan.W;
  const c = Math.cos(scan.rot), s = Math.sin(scan.rot);
  return (x, y) => {
    const dx = x - RADAR_CENTER[0], dy = y - RADAR_CENTER[1];
    const de = c * dx + s * dy, dn = -s * dx + c * dy;
    return [scan.W / 2 + de / km, scan.H / 2 - dn / km];
  };
}

/** Compass point of a direction (east, north). */
const ARROWS = ["→", "↗", "↑", "↖", "←", "↙", "↓", "↘"];
export function compassArrow(e: number, n: number): string {
  return ARROWS[((Math.round(Math.atan2(n, e) / (Math.PI / 4)) % 8) + 8) % 8]!;
}

/**
 * Draw a scan. `cam`: the camera (storm frame, km) and its view direction (rad from the storm
 * frame's north, clockwise).
 */
export function drawScope(
  ctx: CanvasRenderingContext2D,
  px: Uint8ClampedArray,
  scan: RadarScan,
  cam: { x: number; y: number; yaw: number },
  overlay: boolean,
): void {
  const { W, H, site, st: s, slot } = scan;
  const img = ctx.createImageData(W, H);
  img.data.set(px);
  ctx.putImageData(img, 0, 0);
  const km = RADAR_SPAN_KM / W;
  const toPx = scopeTransform(scan);
  const c = Math.cos(scan.rot), sn = Math.sin(scan.rot);
  // 10 km grid, north-up, through the radar site
  const [sx, sy] = toPx(site[0], site[1]);
  const step = 10 / km;
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  for (let a = sx - Math.ceil(sx / step) * step; a <= W; a += step) {
    ctx.beginPath(); ctx.moveTo(a, 0); ctx.lineTo(a, H); ctx.stroke();
  }
  for (let b = sy - Math.ceil(sy / step) * step; b <= H; b += step) {
    ctx.beginPath(); ctx.moveTo(0, b); ctx.lineTo(W, b); ctx.stroke();
  }
  // camera position and look direction
  const [cx, cy] = toPx(cam.x, cam.y);
  const qx = Math.min(W - 6, Math.max(6, cx));
  const qy = Math.min(H - 6, Math.max(6, cy));
  // the view direction, storm frame (east, north) → north-up
  const fe = Math.sin(cam.yaw), fn = Math.cos(cam.yaw);
  const we = c * fe + sn * fn, wn = -sn * fe + c * fn;
  // (a hollow ring, so the data under it stays readable)
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#ffd84a";
  ctx.beginPath(); ctx.arc(qx, qy, 5, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(qx + we * 5, qy - wn * 5); ctx.lineTo(qx + we * 16, qy - wn * 16); ctx.stroke();
  ctx.lineWidth = 1;
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.font = "10px system-ui";
  // where the radar is from the storm's updraft (it changes as the storm moves past), compass
  const se = c * site[0] + sn * site[1], sNorth = -sn * site[0] + c * site[1];
  ctx.fillText(`radar ${compassArrow(se, sNorth)} ${Math.round(Math.hypot(site[0], site[1]))} km · 10 km grid · N up`, 6, H - 6);
  if (overlay) drawStructure(ctx, s, toPx, 1 / km, slot);
}

/**
 * Top-down check of the storm's structure (Spec 11, STORM-15): gust fronts, updraft,
 * wall cloud, tail cloud and inflow-band lines, clear slot, flanking towers, mesocyclone and
 * tornado, over the radar, so placement can be checked against the conceptual model.
 */
function drawStructure(ctx: CanvasRenderingContext2D, s: StormState, toPx: (x: number, y: number) => [number, number], pxPerKm: number, slot?: Float32Array): void {
  const sk = s.sk;
  const line = (pts: [number, number][], color: string, width: number, dash: number[] = []) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    pts.forEach((p, i) => { const [x, y] = toPx(p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const circle = (c: [number, number], r: number, color: string, dash: number[] = []) => {
    const [x, y] = toPx(c[0], c[1]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(dash);
    ctx.beginPath(); ctx.arc(x, y, r * pxPerKm, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  };
  // gust fronts: forward flank (blue), rear flank (red)
  line(sk.ffgf, "#4aa3ff", 2);
  line(sk.rfgf, "#ff5a5a", 2);
  // tail cloud (cool side of the FFGF) and inflow band (warm side), offset copies of the FFGF
  const offset = (pts: [number, number][], d: number, from: number, to: number) => {
    const out: [number, number][] = [];
    for (let s2 = from; s2 <= to; s2 += 0.5) {
      // walk the polyline to distance s2
      let acc = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!, b = pts[i + 1]!;
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (acc + L >= s2 || i === pts.length - 2) {
          const t = Math.min(1, (s2 - acc) / L);
          const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; // left normal = north side
          out.push([a[0] + (b[0] - a[0]) * t + nx * d, a[1] + (b[1] - a[1]) * t + ny * d]);
          break;
        }
        acc += L;
      }
    }
    return out;
  };
  {
    const [wx, wy, wr] = sk.wall;
    const dx = sk.core[0] - wx, dy = sk.core[1] - wy, L = Math.hypot(dx, dy);
    const ux = dx / L, uy = dy / L;
    const a: [number, number] = [wx + ux * wr * 0.8, wy + uy * wr * 0.8];
    line([a, [a[0] + ux * 3, a[1] + uy * 3]], "#e0e0e0", 3, [2, 3]); // tail cloud
  }
  line(sk.inflow, "#ffd27a", 1.5, [6, 4]); // beaver tail
  for (const b of sk.bands) line(Array.from({ length: 13 }, (_, k) => bandPoint(sk.updraft, b, (k / 12) * b[1])), "#ffd27a", 1, [2, 4]); // inflow bands
  // updraft base (dashed), wall cloud (white), flanking towers (orange)
  circle(sk.updraft, 3.0, "rgba(255,255,255,0.6)", [4, 4]);
  circle([sk.wall[0], sk.wall[1]], sk.wall[2], "#ffffff");
  for (const t of sk.towers) circle([t[0], t[1]], t[2], "#ffa94d");
  // clear slot (yellow), from the same field the cloud is carved with (model.ts precipFields)
  const [cx, cy] = toPx(0, 0);
  if (slot) {
    const { x0, y0, size, n } = PGRID;
    const d = size / n;
    const cell = Math.max(1, d * pxPerKm);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const v = slot[j * n + i]!;
        if (v < 0.3) continue;
        const [px, py] = toPx(x0 + (i + 0.5) * d, y0 + (j + 0.5) * d);
        ctx.fillStyle = `rgba(255,235,80,${(0.45 * Math.min(1, v)).toFixed(2)})`;
        ctx.fillRect(px - cell / 2, py - cell / 2, cell, cell);
      }
    }
  }
  // mesocyclone (+) and tornado (x)
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(cx - 5, cy); ctx.lineTo(cx + 5, cy); ctx.moveTo(cx, cy - 5); ctx.lineTo(cx, cy + 5); ctx.stroke();
  if (s.torStrength > 0.05) {
    const [tx, ty] = toPx(s.torPos[0], s.torPos[1]);
    ctx.strokeStyle = "#ff3df0";
    ctx.beginPath(); ctx.moveTo(tx - 4, ty - 4); ctx.lineTo(tx + 4, ty + 4); ctx.moveTo(tx + 4, ty - 4); ctx.lineTo(tx - 4, ty + 4); ctx.stroke();
  }
}
