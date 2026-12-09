// Deterministic placement: one building per archived event, grouped into districts.
// Within a district, events fill rows from the back to the front in date order, so the newest
// headlines stand at street level and drawing in date order is also correct painter's order.
import { hashStr } from '../../shared/city';
import { DISTRICTS, districtOf } from '../../shared/districts';
import type { BuildingRecord, RegistryEntity } from '../../shared/types';

export const ROW_DY = 0; // rows stand on the same street; depth reads through haze, not lift
const ASPECT = 2.4; // target world width : height, so the whole city fits a screen when zoomed out
const OVERLAP = 0.7; // buildings in a row overlap a little
export const DISTRICT_GAP = 26;
export const MARGIN = 30; // canvas padding around a district

export interface Placed {
  rec: BuildingRecord;
  idx: number; // global chronological index
  district: number; // index into DISTRICTS
  x: number; // world x of left edge
  base: number; // world y of the building's foot (ground = 0, up is negative)
  w: number;
  h: number;
  depth: number; // 0 = front row, 1 = back row
  seed: number;
}

export interface DistrictLayout {
  index: number;
  x0: number; // world x of district's left edge
  width: number;
  height: number; // tallest top above ground, incl. row lift
  rows: number;
  buildings: Placed[];
}

export interface CityLayout {
  districts: DistrictLayout[];
  all: Placed[]; // chronological
  width: number;
  height: number;
}

export const heightFor = (m: number) => Math.round(10 + 190 * Math.pow((m - 1) / 9, 2.2));
export const widthFor = (m: number, seed: number) => 6 + Math.round(m * 1.6) + (seed % 3);

export function layoutCity(records: BuildingRecord[], registry: RegistryEntity[]): CityLayout {
  const reg = new Map(registry.map((e) => [e.id, e]));
  const dIndex = new Map(DISTRICTS.map((d, i) => [d.id, i]));
  const sorted = records.map((rec, idx) => ({ rec, idx })).sort((a, b) => a.rec.d.localeCompare(b.rec.d) || a.idx - b.idx);
  const groups: { rec: BuildingRecord; idx: number }[][] = DISTRICTS.map(() => []);
  sorted.forEach(({ rec }, idx) => groups[dIndex.get(districtOf(rec.e, rec.t, reg)) ?? DISTRICTS.length - 1].push({ rec, idx }));

  const districts: DistrictLayout[] = [];
  const all: Placed[] = [];
  let cursor = 0;
  const dimsAll = groups.map((g) =>
    g.map(({ rec }) => {
      const seed = hashStr(rec.i);
      return { seed, w: widthFor(rec.m, seed), h: Math.round(heightFor(rec.m) * (0.82 + (seed % 37) / 100)) };
    })
  );
  // Pick a shared row count R so that (total facade / R) : tallest ~ ASPECT.
  // The city deepens instead of only widening as history piles up.
  const spans = dimsAll.map((ds) => ds.reduce((a, d) => a + d.w * OVERLAP, 0));
  const total = spans.reduce((a, b) => a + b, 0);
  const tallest = Math.max(40, ...dimsAll.flat().map((d) => d.h));
  const R = Math.max(1, Math.round(total / (ASPECT * tallest)));
  groups.forEach((g, di) => {
    if (!g.length) return;
    const dims = dimsAll[di];
    const width = Math.max(48, Math.round(spans[di] / R));
    // First pass: assign rows.
    const rowOf: number[] = [];
    const xOf: number[] = [];
    let row = 0;
    let x = (row * 7) % 11;
    dims.forEach((d) => {
      if (x + d.w > width && x > 0) {
        row++;
        x = (row * 7) % 11;
      }
      rowOf.push(row);
      xOf.push(x);
      x += Math.max(3, Math.round(d.w * OVERLAP)) + (d.seed % 3) - 1;
    });
    const rows = row + 1;
    let height = 0;
    const placed = g.map(({ rec, idx }, k) => {
      const d = dims[k];
      const lift = (rows - 1 - rowOf[k]) * ROW_DY;
      height = Math.max(height, d.h + lift);
      const p: Placed = {
        rec,
        idx,
        district: di,
        x: cursor + xOf[k],
        base: -lift,
        w: d.w,
        h: d.h,
        depth: rows > 1 ? (rows - 1 - rowOf[k]) / (rows - 1) : 0,
        seed: d.seed
      };
      return p;
    });
    const realWidth = Math.max(...placed.map((p) => p.x + p.w)) - cursor;
    districts.push({ index: di, x0: cursor, width: realWidth, height, rows, buildings: placed });
    all.push(...placed);
    cursor += realWidth + DISTRICT_GAP;
  });
  all.sort((a, b) => a.idx - b.idx);
  return { districts, all, width: Math.max(1, cursor - DISTRICT_GAP), height: Math.max(1, ...districts.map((d) => d.height)) };
}
