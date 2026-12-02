import { MAP_PLAN } from './plan.ts';

export type MapRoom = {
  id: string;
  label: string;
  floor: 1 | 2;
  cx: number;
  cy: number;
};

const ROOM_LABELS = [
  ['kitchen', 'Cocina'], ['living', 'Living'], ['dining', 'Comedor'],
  ['entry', 'Entrada'], ['study', 'Estudio'], ['pantry', 'Despensa'],
  ['guest-bath', 'Baño visitas'], ['porch', 'Galería'], ['garage', 'Garage'],
  ['stairs1', 'Escalera'],
  ['hallway', 'Pasillo'], ['master', 'Dormitorio'], ['master-bath', 'Baño suite'],
  ['kids-1', 'Chicos 1'], ['kids-2', 'Chicos 2'], ['bath', 'Baño'],
  ['laundry', 'Lavadero'], ['playroom', 'Juegos'], ['stairs2', 'Escalera'],
] as const;

export const ROOMS: readonly MapRoom[] = ROOM_LABELS.map(([id, label]) => {
  const geometry = MAP_PLAN.rooms[id as keyof typeof MAP_PLAN.rooms];
  if (!geometry) throw new Error(`No generated Map room: ${id}`);
  return { id, label, floor: geometry.floor,
    cx: geometry.center.x / MAP_PLAN.canvas.width * 100,
    cy: geometry.center.y / MAP_PLAN.canvas.height * 100 };
});

export const ROOM_BY_ID: ReadonlyMap<string, MapRoom> = new Map(
  ROOMS.map((room) => [room.id, room]),
);

export type MapArea = {
  id: string;
  label: string;
};

// Zones a spell can apply to that are bigger than one room but smaller than
// the whole house. Ids share a namespace with ROOMS ids and must not collide.
export const AREAS = [
  { id: 'downstairs', label: 'Planta baja' },
  { id: 'upstairs', label: 'Planta alta' },
  { id: 'outside', label: 'Afuera' },
] as const satisfies readonly MapArea[];
