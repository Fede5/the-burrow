import { describe, expect, test } from 'bun:test';
import { build, normalizedArea } from '../tools/map/house.ts';

const HOUSE = {
  rooms: [
    { id: 'a', label: 'Cocina', floor: 1 as const, rect: [0, 0, 4, 3] as [number, number, number, number], areas: ['Kitchen'] },
    { id: 'b', label: 'Living', floor: 1 as const, rect: [4.15, 0, 4, 3] as [number, number, number, number], areas: ["Living Room"] },
    { id: 'c', label: 'Arriba', floor: 2 as const, rect: [0, 0, 4, 3] as [number, number, number, number], areas: ['Fede’s bathroom'] },
  ],
  doors: [{ floor: 1 as const, at: [4, 1.5] as [number, number], w: 1, dir: 'v' as const }],
};

describe('tools/map/house.ts (es-ar fork)', () => {
  test('rooms land on the canvas with their floor, centre and art', () => {
    const out = build(HOUSE);
    const rooms = out.plan.rooms as Record<string, { floor: number; center: { x: number; y: number }; art: string }>;
    expect(Object.keys(rooms)).toEqual(['a', 'b', 'c']);
    expect(rooms.c.floor).toBe(2);
    expect(rooms.a.art).toBe('/map/house-rooms/a.svg');
    for (const r of Object.values(rooms)) {
      expect(r.center.x).toBeGreaterThan(0); expect(r.center.x).toBeLessThan(1067);
      expect(r.center.y).toBeGreaterThan(0); expect(r.center.y).toBeLessThan(1067);
    }
    expect(out.labels).toEqual([['a', 'Cocina'], ['b', 'Living'], ['c', 'Arriba']]);
  });
  test('HA areas map by their normalised name', () => {
    const out = build(HOUSE);
    expect(out.areaRooms).toEqual({ kitchen: 'a', living_room: 'b', fede_s_bathroom: 'c' });
    expect(normalizedArea("Fede's Room")).toBe('fede_s_room');
  });
  test('a door cuts its wall in two', () => {
    const ink = build(HOUSE).ink[1] as { d: string }[];
    const noDoor = build({ ...HOUSE, doors: [] }).ink[1] as { d: string }[];
    expect(ink.length).toBe(noDoor.length + 1);
  });
  test('bad ids are refused', () => {
    expect(() => build({ rooms: [{ id: 'Bad Id', label: 'x', floor: 1, rect: [0, 0, 1, 1] }] })).toThrow();
  });
});
