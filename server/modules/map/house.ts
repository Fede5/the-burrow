/**
 * The house the Map draws (es-ar fork): room ids and labels, and which Home
 * Assistant area belongs to which room. This committed copy is the upstream
 * sample house; tools/map/house.ts rewrites this file, plan.ts, the area
 * fixture and the floor art from a private house.json before a build.
 */
export const ROOM_LABELS = [
  ['kitchen', 'Cocina'], ['living', 'Living'], ['dining', 'Comedor'],
  ['entry', 'Entrada'], ['study', 'Estudio'], ['pantry', 'Despensa'],
  ['guest-bath', 'Baño visitas'], ['porch', 'Galería'], ['garage', 'Garage'],
  ['stairs1', 'Escalera'],
  ['hallway', 'Pasillo'], ['master', 'Dormitorio'], ['master-bath', 'Baño suite'],
  ['kids-1', 'Chicos 1'], ['kids-2', 'Chicos 2'], ['bath', 'Baño'],
  ['laundry', 'Lavadero'], ['playroom', 'Juegos'], ['stairs2', 'Escalera'],
] as const;

/** Normalised HA area name (lowercase, non-alphanumerics as "_") -> room id. */
export const AREA_ROOMS: Readonly<Record<string, string>> = {
  kitchen: 'kitchen',
  living_room: 'living',
  dining_room: 'dining',
  entry: 'entry',
  guest_bathroom: 'guest-bath',
  pantry: 'pantry',
  study: 'study',
  porch: 'porch',
  front_porch: 'porch',
  garage: 'garage',
  stairs: 'stairs1',
  hallway: 'hallway',
  upstairs_hall: 'hallway',
  master_bedroom: 'master',
  primary_bedroom: 'master',
  master_bathroom: 'master-bath',
  primary_bath: 'master-bath',
  kids_room_1: 'kids-1',
  kids_room_2: 'kids-2',
  family_bath: 'bath',
  kid_bathroom: 'bath',
  laundry: 'laundry',
  playroom: 'playroom',
  g: 'master',
};
