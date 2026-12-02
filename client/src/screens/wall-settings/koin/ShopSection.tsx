/**
 * The parents' wall settings, Burrow Koin: the shop's prizes, pictures and prices (run ISA wall-kit, ISC-81):
 * lane G's file, one section of /wall-settings (WallSettings.tsx). A parent
 * signed in on a phone sets it here; nothing in it is reachable from the wall.
 *
 * Approved mockup beats-9-parents.html, screens 5 and 6: the price list the
 * girls see at the wall, each thing with its picture, name and price; tap one to
 * change it, or add one. A picture is chosen from the painted set by its word;
 * its box draws the kit's `shop/<key>` (KitPicture, the file the wall draws too),
 * and stays empty when the kit holds no such picture. Nothing is preset. Taking a thing out keeps it, because a request names it.
 */
import { useRef, useState } from 'react';
import type { WallSettingsSectionProps } from '../sections.ts';
import { SHOP_PICTURES, shopPictureKey } from '../../../../../shared/koin-shop.ts';
import { KitPicture } from '../../../wall/kit/KitPicture.tsx';
import { KIT, type KitLists } from '../../../wall/kit/kit.ts';
import { KoinHead, KoinWaiting, useKoinFamily } from './KoinParts.tsx';
import { priceCheck, sendFailureWords, sendItem, sendNewItem, sendTakeOut, type KoinItem } from './koin-client.ts';

export const READY: boolean = true;

/** A thing being written: `id` null for a new one; the price as typed. */
export type ShopDraft = { id: string | null; name: string; picture: string; price: string };
export type ShopActions = { onOpen: (draft: ShopDraft) => void; onDraft: (draft: ShopDraft) => void; onSave: () => void; onTakeOut: () => void; onClose: () => void };

const pictureWords = (key: string) => SHOP_PICTURES.find((p) => p.key === key)?.words ?? key;

/** A picture's box on the phone, in CSS px (koin-settings.css). */
const PICTURE_PX = 64;

export function ShopView({ shop, draft, saving, message, actions, kit = KIT }: { shop: KoinItem[]; draft: ShopDraft | null; saving: boolean; message: string; actions: ShopActions; kit?: KitLists }) {
  if (draft) {
    const price = priceCheck(draft.price), named = draft.name.trim().length > 0 && draft.name.trim().length <= 60, pictured = SHOP_PICTURES.some((p) => p.key === draft.picture);
    const set = (change: Partial<ShopDraft>) => actions.onDraft({ ...draft, ...change });
    return (
      <section className="card koin-card" aria-label={draft.id ? `Cambiar ${draft.name}` : 'Algo nuevo para la tienda'}>
        <label className="tasks-field">Nombre
          <input type="text" maxLength={60} value={draft.name} disabled={saving} onChange={(e) => { const name = e.currentTarget.value; set({ name }); }} />
        </label>
        <p className="koin-label">Imagen <span>Elegida: {pictured ? pictureWords(draft.picture) : 'ninguna todavía'}</span></p>
        <div className="koin-pictures" role="group" aria-label="Elegí una imagen">
          {SHOP_PICTURES.map((p) => (
            <button type="button" key={p.key} className="btn btn-quiet koin-picture" aria-pressed={draft.picture === p.key} disabled={saving} onClick={() => set({ picture: p.key })}>
              <span className="koin-picture-box" data-picture={p.key} aria-hidden="true"><KitPicture place="shop" name={p.key} on="card" size={PICTURE_PX} kit={kit} /></span><span>{p.words}</span>
            </button>
          ))}
        </div>
        <label className="tasks-field">Precio en Koin
          <input type="number" inputMode="numeric" min={1} max={10000} step={1} value={draft.price} disabled={saving} onChange={(e) => { const raw = e.currentTarget.value; set({ price: raw }); }} />
        </label>
        {!price.ok && draft.price !== '' ? <p className="koin-why">{price.why}</p> : null}
        <button type="button" className="btn koin-send" disabled={saving || !price.ok || !named || !pictured} onClick={actions.onSave}>{draft.id ? 'Guardar' : 'Poner en la tienda'}</button>
        {draft.id ? <button type="button" className="btn btn-quiet koin-send" disabled={saving} onClick={actions.onTakeOut}>Sacar de la tienda</button> : null}
        <button type="button" className="btn btn-quiet" disabled={saving} onClick={actions.onClose}>Volver a la lista de precios</button>
        {message ? <p className="koin-message" role="status">{message}</p> : null}
      </section>
    );
  }
  return (
    <>
      <section className="card koin-card" aria-label="La lista de precios">
        {shop.length ? shop.map((item) => (
          <button type="button" key={item.id} className="btn btn-quiet koin-shoprow" onClick={() => actions.onOpen({ id: item.id, name: item.name, picture: item.picture, price: String(item.price) })}>
            <span className="koin-picture-box" data-picture={shopPictureKey(item.picture)} aria-hidden="true"><KitPicture place="shop" name={shopPictureKey(item.picture)} on="card" size={PICTURE_PX} kit={kit} /></span><b>{item.name}</b><span className="koin-shoprow-price">{item.price} Koin</span><span className="koin-shoprow-go">Cambiar</span>
          </button>
        )) : <p className="koin-empty">La tienda está vacía. Agregá lo primero que los chicos puedan pedir.</p>}
        <button type="button" className="btn koin-send" onClick={() => actions.onOpen({ id: null, name: '', picture: '', price: '' })}>Agregar algo</button>
      </section>
      {message ? <p className="koin-message" role="status">{message}</p> : null}
    </>
  );
}

export function ShopSection({ go }: WallSettingsSectionProps) {
  const { family, problem, reload } = useKoinFamily();
  const [draft, setDraft] = useState<ShopDraft | null>(null), [saving, setSaving] = useState(false), [message, setMessage] = useState('');
  const sending = useRef(false);
  const run = async (work: () => Promise<unknown>, done: string, retry: string, refreshOnAmbiguous = false) => {
    if (sending.current) return;
    sending.current = true;
    setSaving(true); setMessage('');
    try { await work(); await reload(); setDraft(null); setMessage(done); }
    catch (error) {
      setMessage(sendFailureWords(error, retry));
      const status = (error as { status?: unknown } | null)?.status;
      const definiteNo = typeof status === 'number' && status >= 400 && status < 500;
      if (refreshOnAmbiguous && !definiteNo) await reload();
    }
    finally { sending.current = false; setSaving(false); }
  };
  const actions: ShopActions = {
    onOpen: (next) => { setDraft(next); setMessage(''); },
    onDraft: setDraft,
    onClose: () => { if (sending.current) return; setDraft(null); setMessage(''); void reload(); },
    onSave: () => {
      if (!draft) return;
      const price = priceCheck(draft.price);
      if (!price.ok) return;
      const fields = { name: draft.name.trim(), picture: draft.picture, price: price.price };
      void run(() => (draft.id ? sendItem(draft.id, fields) : sendNewItem(fields)), `${fields.name} está en la tienda a ${fields.price} Koin. La pared ya lo muestra.`,
        draft.id ? 'Tocá Guardar de nuevo: fija el mismo nombre, imagen y precio.' : 'Mirá primero la lista de precios: si está ahí, se guardó.', !draft.id);
    },
    onTakeOut: () => { if (draft?.id) void run(() => sendTakeOut(draft.id!), `${draft.name} ya no está en la tienda.`, 'Tocalo de nuevo: sacarlo dos veces es lo mismo.'); },
  };
  return (
    <section className="koin-page" aria-label="La tienda">
      <KoinHead title="La tienda" sub={family ? `${family.shop.length} ${family.shop.length === 1 ? 'cosa' : 'cosas'} para pedir` : 'la lista de precios que ven los chicos'} go={go} />
      {family ? <ShopView shop={family.shop} draft={draft} saving={saving} message={message} actions={actions} /> : <KoinWaiting problem={problem} message={message} opening="Abriendo la tienda…" />}
    </section>
  );
}
