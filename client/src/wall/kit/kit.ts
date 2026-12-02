/**
 * The wall's picture kit (run ISA wall-kit ISC-5, ISC-8,
 * ISC-120, ISC-153): every painted picture the new wall screens draw, as an
 * SVG file the Burrow serves from `client/public/wall/kit/`. The Pi has no
 * emoji font, so a picture is always one of these files, never a glyph.
 *
 * The files are lane B's, drawn after Alex's yes on the redrawn sheet, and so
 * are the entries below. Each entry has a file for a cream card
 * (`<group>/<key>.svg`) and, when `ground` is true, one for the jewel ground
 * (`<group>/<key>.ground.svg`). The root pictures (the coin, the whole family's
 * mark, the masthead) sit at the kit's root.
 *
 * test/wall-beats-places.test.ts holds the folder and this list to each other:
 * every file is named here and every entry has its files, every file is an SVG
 * by its bytes with nothing outside the Burrow in it, and every kit address in
 * the client names an entry. While both are empty the sweep says so and passes.
 */

/** Where the kit is served from: client/public/wall/kit/ in the build. */
export const KIT_ROOT = '/wall/kit';

/** Task pictures, shop prizes, weather marks and the small marks (dinner, note, countdown, timer). */
export const KIT_GROUPS = ['task', 'shop', 'wx', 'mark'] as const;
export type KitGroup = (typeof KIT_GROUPS)[number];
/** A picture at the kit's root rather than in a group. */
export type KitPlace = KitGroup | 'root';

export type KitEntry = {
  /** The file's name without `.svg`: lower case, words joined by `-`. */
  key: string;
  /** What it shows, in words, for a person who cannot see it. */
  label: string;
  /** True when a second file is drawn for the jewel ground. */
  ground: boolean;
};

/**
 * Lane B's lists, drawn in the hand Alex picked on 2026-11-22 ("C · Theatre poster": each task on a
 * footlit stage under an arch, each prize in a gold rosette). The drawing scripts live beside the
 * mockups, never in the repo (`mockups/previews/beats-assets/v2c/gen/kit.py`); re-running them
 * writes these files byte for byte. A task key matches its group in `shared/tasks-pictures.ts`
 * where that list has one; `any` is the fallback in both the tasks and the shop.
 */
export const KIT: Readonly<Record<KitPlace, readonly KitEntry[]>> = {
  root: [
    { key: 'koin', label: 'Koin de la Madriguera: una moneda de oro con una K', ground: true },
    { key: 'koin-small', label: 'Koin de la Madriguera, chica: una moneda de oro con una K', ground: true },
    { key: 'family', label: 'Toda la familia: ocho figuras bajo la luna', ground: false },
    { key: 'masthead', label: 'La Madriguera Diaria, el título de la portada', ground: false },
  ],
  task: [
    { key: 'bed', label: 'Hacer la cama: una cama con una luna en el respaldo', ground: true },
    { key: 'teeth', label: 'Lavarse los dientes: un diente sonriente y un cepillo', ground: true },
    { key: 'kitchen', label: 'La cocina: una sartén con un huevo humeante', ground: true },
    { key: 'dishes', label: 'Los platos: un plato, una esponja y burbujas de jabón', ground: true },
    { key: 'bathroom', label: 'El baño: un inodoro reluciente', ground: true },
    { key: 'laundry', label: 'La ropa: un canasto de ropa', ground: true },
    { key: 'book', label: 'Leer: un libro abierto con estrellas que salen de él', ground: true },
    { key: 'piano', label: 'Piano: un piano con notas musicales', ground: true },
    { key: 'plants', label: 'Regar las plantas: una regadera y una maceta', ground: true },
    { key: 'toys', label: 'Juguetes: un cajón de juguetes con un osito y un bloque', ground: true },
    { key: 'shoes', label: 'Zapatos: un par de zapatos uno al lado del otro', ground: true },
    { key: 'broom', label: 'Barrer: una escoba y un montoncito de polvo', ground: true },
    { key: 'dogs', label: 'Darles de comer a los perros: un perro y un plato lleno', ground: true },
    { key: 'dressed', label: 'Vestirse: un vestido en una percha', ground: true },
    { key: 'hair', label: 'Cepillarse el pelo: un cepillo y un moño', ground: true },
    { key: 'school', label: 'Tarea de la escuela: una pizarra, un lápiz y una manzana', ground: true },
    { key: 'table', label: 'Poner la mesa: una mesa con platos, una taza y una vela', ground: true },
    { key: 'fold', label: 'Doblar la ropa: una pila de ropa doblada', ground: true },
    { key: 'bath', label: 'Hora del baño: una bañera con burbujas y un patito', ground: true },
    { key: 'wipe', label: 'Limpiar: un rociador y un trapo', ground: true },
    { key: 'trash', label: 'Sacar la basura: un tacho con su tapa', ground: true },
    { key: 'any', label: 'Cualquier otra tarea: una lista con tildes y una estrella', ground: true },
  ],
  shop: [
    { key: 'dice', label: 'Un juego de mesa: dos dados', ground: true },
    { key: 'moon', label: 'Quedarse despierto hasta tarde: una luna dormida y un reloj', ground: true },
    { key: 'ice-cream', label: 'Helado: un cucurucho con dos bochas y una cereza', ground: true },
    { key: 'popcorn', label: 'Una película: una caja de pochoclo', ground: true },
    { key: 'cupcake', label: 'Algo dulce: un cupcake con una cereza', ground: true },
    { key: 'paint', label: 'Pintar: una paleta de pintura y un pincel', ground: true },
    { key: 'pizza', label: 'Elegir la cena: una porción de pizza', ground: true },
    { key: 'fort', label: 'Noche de fuerte: un fuerte de mantas con una bandera', ground: true },
    { key: 'campfire', label: 'Una fogata: troncos, llamas y un malvavisco', ground: true },
    { key: 'gift', label: 'Una sorpresa: un regalo envuelto con un moño', ground: true },
    { key: 'kite', label: 'La plaza: un barrilete con cola de moños', ground: true },
    { key: 'any', label: 'Cualquier otra cosa: un boleto dorado con una estrella', ground: true },
  ],
  wx: [
    { key: 'clear', label: 'Despejado: un sol sonriente', ground: true },
    { key: 'clear-night', label: 'Noche despejada: una luna creciente y estrellas', ground: true },
    { key: 'partly-cloudy', label: 'Parcialmente nublado: un sol detrás de una nube', ground: true },
    { key: 'cloudy', label: 'Nublado: dos nubes', ground: true },
    { key: 'rain', label: 'Lluvia: una nube con gotas', ground: true },
    { key: 'storm', label: 'Tormenta: una nube oscura con un rayo', ground: true },
    { key: 'snow', label: 'Nieve: una nube con copos', ground: true },
    { key: 'fog', label: 'Niebla: una nube sobre tres franjas de bruma', ground: true },
    { key: 'wind', label: 'Viento: ráfagas onduladas y una hoja voladora', ground: true },
  ],
  mark: [
    { key: 'dinner', label: 'Cena: un plato entre un tenedor y un cuchillo', ground: true },
    { key: 'countdown', label: 'Cuenta regresiva: una hoja de calendario con una estrella', ground: true },
    { key: 'timer', label: 'Temporizador: un cronómetro', ground: true },
    { key: 'note', label: 'La nota: un papel con chinche y una lapicera', ground: true },
  ],
};

/** The kit's lists as kitPicture reads them: KIT itself, or a test's own lists. */
export type KitLists = Readonly<Record<KitPlace, readonly KitEntry[]>>;

/**
 * A kit picture as it is drawn: the file it is served from and its words. Null
 * when the kit holds no such picture, or holds it only for the other ground.
 */
export function kitPicture(place: KitPlace, key: string, on: 'card' | 'ground' = 'card', kit: KitLists = KIT): { src: string; label: string } | null {
  const entry = kit[place].find((item) => item.key === key);
  if (!entry) return null;
  if (on === 'ground' && !entry.ground) return null;
  const folder = place === 'root' ? KIT_ROOT : `${KIT_ROOT}/${place}`;
  return { src: `${folder}/${key}${on === 'ground' ? '.ground' : ''}.svg`, label: entry.label };
}

/** The file a kit entry is served from, or null when the kit holds no such picture. */
export function kitSrc(place: KitPlace, key: string, on: 'card' | 'ground' = 'card'): string | null {
  return kitPicture(place, key, on)?.src ?? null;
}

/** Every file the kit should hold, relative to its root: what the sweep compares with the folder. */
export function kitFiles(): string[] {
  return (Object.keys(KIT) as KitPlace[]).flatMap((place) => KIT[place].flatMap((entry) => {
    const base = place === 'root' ? entry.key : `${place}/${entry.key}`;
    return entry.ground ? [`${base}.svg`, `${base}.ground.svg`] : [`${base}.svg`];
  }));
}
