import { useEffect, useState } from 'react';
import { api, type GroceryPanelItem } from '../../api.ts';

/** How often the card reads the list again; the panel block's `needs` count moves it sooner. */
const GROCERY_TICK_MS = 60_000;
/** Lines that fit the 536 by 280 slot at the card's type size; the rest is counted, not cut. */
const GROCERY_SHOWN = 6;

/**
 * LA LISTA on the home board (es-ar fork): the family's grocery list in the
 * slot upstream gives the week's verse. Read-only, like the rest of the board:
 * the wall has no login, so adding and ticking stay on the phones and the
 * Grocery door. `needs` comes with every panel read, so a change to it
 * fetches the names again at once.
 */
export function GroceryCard({ needs }: { needs: number | undefined }) {
  const [items, setItems] = useState<GroceryPanelItem[] | null>(null);
  const [lost, setLost] = useState(false);
  useEffect(() => {
    let live = true;
    const read = () => api.panelGroceryState()
      .then((state) => { if (live) { setItems(state.items); setLost(false); } })
      .catch(() => { if (live) setLost(true); });
    void read();
    const timer = setInterval(read, GROCERY_TICK_MS);
    return () => { live = false; clearInterval(timer); };
  }, [needs]);
  const shown = (items ?? []).slice(0, GROCERY_SHOWN);
  const more = (items?.length ?? 0) - shown.length;
  return (
    <section className="wall-card wall-verse wall-grocery" data-wall-card="grocery" aria-label="La lista">
      <h2 className="wall-label">La lista {items?.length ? <em>{items.length} {items.length === 1 ? 'cosa' : 'cosas'}</em> : null}</h2>
      {items === null
        ? <p className="wall-v wall-v-none">{lost ? 'No se pudo leer la lista' : 'Leyendo la lista…'}</p>
        : items.length === 0
          ? <p className="wall-v wall-v-none">No falta nada</p>
          : (
            <ul className="wall-grocery-list">
              {shown.map((item) => (
                <li key={item.id}>{item.name}{item.qty_note ? <span> · {item.qty_note}</span> : null}</li>
              ))}
              {more > 0 ? <li className="wall-grocery-more">y {more} más</li> : null}
            </ul>
          )}
    </section>
  );
}
