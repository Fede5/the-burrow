// Draws OUR house for the Map (es-ar fork) from a private house.json, in place of the upstream
// sample house. usage: bun tools/map/house.ts <house.json> [<ha-areas.json>]
//
// Writes, all inside the checkout (the deploy runs it before `bun run build`):
//   server/modules/map/plan.ts             MAP_PLAN (same shape as the sample's; empty furniture)
//   server/modules/map/house.ts            ROOM_LABELS + AREA_ROOMS
//   server/modules/map/fixtures/ha-areas.json   (when a second file is given)
//   client/src/wall/map/plan-ink.ts        the walls, stroke by stroke, for the wall's ink
//   client/public/map/house-f{1,2}.svg     the floor drawing (Map, Keeper, mini map)
//   client/public/map/house-ink-f{1,2}.svg the etched layer under the wall's ink (transparent)
//   client/public/map/house-rooms/<id>.svg each room's close-up (a crop of its floor)
//   client/public/map/plan-still-f{1,2}.svg via the existing plan-still tool
//
// house.json (metres; x to the right, y from the back of the lot towards the street):
//   { "rooms": [ { "id", "label", "floor": 1|2, "rect": [x, y, w, h] | "polygon": [[x, y], ...],
//                  "areas": ["HA area name", ...], "outside"?: true } ],
//     "doors": [ { "floor", "at": [x, y], "w", "dir": "h"|"v" } ],
//     "stairs"?: { "1": [x, y, w, h], "2": [x, y, w, h] } }
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Pt = [number, number];
type Room = { id: string; label: string; floor: 1 | 2; rect?: [number, number, number, number]; polygon?: Pt[]; areas?: string[]; outside?: boolean };
type Door = { floor: 1 | 2; at: Pt; w: number; dir: 'h' | 'v' };
type House = { rooms: Room[]; doors?: Door[]; stairs?: Partial<Record<'1' | '2', [number, number, number, number]>> };

const CANVAS = 1067;
const INK = '#3a2213';
const PAPER = '#f7f1e6';
const OUTSIDE = '#e4ebd6';
const WALL_W = 5;

export function roomPolygon(room: Room): Pt[] {
  if (room.polygon) return room.polygon;
  if (!room.rect) throw new Error(`room ${room.id} needs rect or polygon`);
  const [x, y, w, h] = room.rect;
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

/** Fit every room of both floors in the square canvas with a margin. */
export function fit(house: House) {
  const pts = house.rooms.flatMap(roomPolygon);
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs); const maxX = Math.max(...xs);
  const minY = Math.min(...ys); const maxY = Math.max(...ys);
  const scale = Math.floor((CANVAS * 0.84) / Math.max(maxX - minX, maxY - minY));
  const offX = minX - (CANVAS / scale - (maxX - minX)) / 2;
  const offY = minY - (CANVAS / scale - (maxY - minY)) / 2;
  const px = ([x, y]: Pt): Pt => [Math.round((x - offX) * scale), Math.round((y - offY) * scale)];
  return { scale, offX, offY, px };
}

type Seg = { a: Pt; b: Pt; room: string };

/** Each room's outline as axis-aligned wall segments (canvas px), with the doors cut out. */
export function walls(house: House, floor: 1 | 2, px: (p: Pt) => Pt): Seg[] {
  const doors = (house.doors ?? []).filter((d) => d.floor === floor).map((d) => {
    const [cx, cy] = px(d.at); const half = Math.round(d.w * (px([1, 0])[0] - px([0, 0])[0]) / 2);
    return { dir: d.dir, c: d.dir === 'h' ? cy : cx, lo: (d.dir === 'h' ? cx : cy) - half, hi: (d.dir === 'h' ? cx : cy) + half };
  });
  const out: Seg[] = [];
  for (const room of house.rooms.filter((r) => r.floor === floor && !r.outside)) {
    const poly = roomPolygon(room).map(px);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]; const b = poly[(i + 1) % poly.length];
      const horizontal = a[1] === b[1];
      const fixed = horizontal ? a[1] : a[0];
      let lo = Math.min(horizontal ? a[0] : a[1], horizontal ? b[0] : b[1]);
      const hi = Math.max(horizontal ? a[0] : a[1], horizontal ? b[0] : b[1]);
      const cuts = doors.filter((d) => (d.dir === 'h') === horizontal && Math.abs(d.c - fixed) <= 8 && d.hi > lo && d.lo < hi)
        .sort((p, q) => p.lo - q.lo);
      const piece = (s: number, e: number) => {
        if (e - s < 2) return;
        out.push(horizontal ? { a: [s, fixed], b: [e, fixed], room: room.id } : { a: [fixed, s], b: [fixed, e], room: room.id });
      };
      for (const cut of cuts) { piece(lo, Math.max(lo, cut.lo)); lo = Math.max(lo, cut.hi); }
      piece(lo, hi);
    }
  }
  return out;
}

const centroid = (poly: Pt[]): Pt => {
  // the middle of the bounding box: good enough for the rectangles and L-shapes of a house
  const xs = poly.map((p) => p[0]); const ys = poly.map((p) => p[1]);
  return [Math.round((Math.min(...xs) + Math.max(...xs)) / 2), Math.round((Math.min(...ys) + Math.max(...ys)) / 2)];
};

const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

function floorSvg(house: House, floor: 1 | 2, px: (p: Pt) => Pt, segs: Seg[], etched: boolean): string {
  const rooms = house.rooms.filter((r) => r.floor === floor);
  const fills = rooms.map((r) => `<polygon points="${roomPolygon(r).map(px).map((p) => p.join(',')).join(' ')}" fill="${r.outside ? OUTSIDE : PAPER}"/>`).join('\n');
  const lines = segs.map((s) => `<path d="M${s.a[0]} ${s.a[1]}L${s.b[0]} ${s.b[1]}"/>`).join('\n');
  const stairs = house.stairs?.[String(floor) as '1' | '2'];
  let steps = '';
  if (stairs) {
    const [x, y, w, h] = stairs; const [x0, y0] = px([x, y]); const [x1, y1] = px([x + w, y + h]);
    const n = 6;
    for (let i = 1; i < n; i++) { const yy = Math.round(y0 + (y1 - y0) * i / n); steps += `<path d="M${x0} ${yy}L${x1} ${yy}"/>`; }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS}" height="${CANVAS}" viewBox="0 0 ${CANVAS} ${CANVAS}">
${etched ? '' : `<g>${fills}</g>`}
<g fill="none" stroke="${INK}" stroke-width="${etched ? 3 : WALL_W}" stroke-linecap="square">
${lines}
</g>
<g fill="none" stroke="${INK}" stroke-width="1.5" opacity="0.7">${steps}</g>
</svg>
`;
}

function roomSvg(floorDrawing: string, crop: { x: number; y: number; w: number; h: number }): string {
  return floorDrawing.replace(/viewBox="[^"]*"/, `viewBox="${crop.x} ${crop.y} ${crop.w} ${crop.h}"`)
    .replace(/width="\d+" height="\d+"/, `width="${crop.w}" height="${crop.h}"`);
}

export function normalizedArea(value: string): string {
  return value.trim().toLowerCase().replaceAll(/[^a-z0-9]+/g, '_').replaceAll(/^_+|_+$/g, '');
}

export function build(house: House) {
  const ids = new Set<string>();
  for (const r of house.rooms) {
    if (!/^[a-z0-9-]+$/.test(r.id)) throw new Error(`room id must be lowercase letters, digits or "-": ${r.id}`);
    if (ids.has(r.id)) throw new Error(`room id twice: ${r.id}`);
    ids.add(r.id);
  }
  const { scale, offX, offY, px } = fit(house);
  const floors = [1, 2] as const;
  const segs = { 1: walls(house, 1, px), 2: walls(house, 2, px) };
  const art = { 1: floorSvg(house, 1, px, segs[1], false), 2: floorSvg(house, 2, px, segs[2], false) };
  const etch = { 1: floorSvg(house, 1, px, segs[1], true), 2: floorSvg(house, 2, px, segs[2], true) };
  const rooms: Record<string, unknown> = {};
  const roomArt: Record<string, string> = {};
  for (const r of house.rooms) {
    const poly = roomPolygon(r).map(px);
    const xs = poly.map((p) => p[0]); const ys = poly.map((p) => p[1]);
    const pad = 12;
    const crop = { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + 2 * pad, h: Math.max(...ys) - Math.min(...ys) + 2 * pad };
    const [cx, cy] = centroid(poly);
    rooms[r.id] = { floor: r.floor, polygon: poly.map(([x, y]) => ({ x, y })), center: { x: cx, y: cy }, crop, art: `/map/house-rooms/${r.id}.svg` };
    roomArt[r.id] = roomSvg(art[r.floor], crop);
  }
  const plan = {
    canvas: { width: CANVAS, height: CANVAS, scale, minX: Number(offX.toFixed(2)), minZ: Number(offY.toFixed(2)) },
    floors: Object.fromEntries(floors.map((f) => [String(f), { image: `/map/house-f${f}.svg`, ink: `/map/house-ink-f${f}.svg` }])),
    rooms,
    openings: { 1: [], 2: [] },
    stairOpening: { 1: [], 2: [] },
    furniture: { 1: [], 2: [] },
    sourceRoomMap: Object.fromEntries(floors.map((f) => [String(f), Object.fromEntries(house.rooms.filter((r) => r.floor === f).map((r) => [r.id, r.id]))])),
    garage: { x: 0, z: 0, w: 0, d: 0 },
    porch: { x: 0, z: 0, w: 0, d: 0 },
  };
  const ink = Object.fromEntries(floors.map((f) => [f, segs[f].map((s, i) => ({
    tag: 'path', d: `M${s.a[0]} ${s.a[1]}L${s.b[0]} ${s.b[1]}`, tone: 'wall', w: WALL_W, cap: 'square',
    wall: `f${f}-${s.room}-${i}`, main: true, at: Math.min(s.a[1], s.b[1]),
  }))]));
  const areaRooms: Record<string, string> = {};
  for (const r of house.rooms) for (const a of r.areas ?? []) areaRooms[normalizedArea(a)] = r.id;
  return { plan, ink, art, etch, roomArt, labels: house.rooms.map((r) => [r.id, r.label]), areaRooms };
}

if (import.meta.main) {
  const [houseFile, areasFile] = Bun.argv.slice(2);
  if (!houseFile) { console.error('usage: bun tools/map/house.ts <house.json> [<ha-areas.json>]'); process.exit(2); }
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const out = build(JSON.parse(readFileSync(houseFile, 'utf8')) as House);
  const banner = '// GENERATED by tools/map/house.ts from a private house.json. Do not edit.\n';
  writeFileSync(`${root}server/modules/map/plan.ts`, `${banner}export const MAP_PLAN = ${JSON.stringify(out.plan, null, 2)} as const;\n`);
  writeFileSync(`${root}server/modules/map/house.ts`, `${banner}export const ROOM_LABELS = ${JSON.stringify(out.labels)} as const;\n\nexport const AREA_ROOMS: Readonly<Record<string, string>> = ${JSON.stringify(out.areaRooms, null, 2)};\n`);
  const inkFile = `${root}client/src/wall/map/plan-ink.ts`;
  const inkSrc = readFileSync(inkFile, 'utf8');
  const head = inkSrc.slice(0, inkSrc.indexOf('export const PLAN_INK'));
  writeFileSync(inkFile, `${head}export const PLAN_INK: Record<1 | 2, readonly PlanInkShape[]> = ${JSON.stringify(out.ink, null, 1)};\n`);
  mkdirSync(`${root}client/public/map/house-rooms`, { recursive: true });
  for (const f of [1, 2] as const) {
    writeFileSync(`${root}client/public/map/house-f${f}.svg`, out.art[f]);
    writeFileSync(`${root}client/public/map/house-ink-f${f}.svg`, out.etch[f]);
  }
  for (const [id, svg] of Object.entries(out.roomArt)) writeFileSync(`${root}client/public/map/house-rooms/${id}.svg`, svg);
  if (areasFile) {
    const areas = JSON.parse(readFileSync(areasFile, 'utf8')) as Record<string, string[]>;
    const kept = Object.fromEntries(Object.entries(areas).filter(([name]) => name !== '(no area)'));
    writeFileSync(`${root}server/modules/map/fixtures/ha-areas.json`, `${JSON.stringify({ areas: kept }, null, 2)}\n`);
  }
  console.log(`house: ${Object.keys(out.plan.rooms).length} rooms, scale ${out.plan.canvas.scale} px/m`);
}
