import { useEffect, useRef, useState } from 'react';
import { api, type StudyVerseOrder, type StudyVerseOrderRow } from '../../api.ts';
import { kept } from '../../kept.ts';
import { goTo, REMEMBRALL_PATHS } from './paths.ts';

/**
 * Verse order (P8b; ISA F7): the order everyone meets a deck's new verses in. Anki's
 * Reposition New Cards done once for the house (AB-53): a parent moves a verse up, down, to the
 * front, or to a numbered place, and each move saves as it is made (ISC-69, 70). Undo moves the
 * last one back. Parents only: anyone else is told so and sees no control.
 *
 * The days on each verse are for someone on the deck's number who starts today; a verse still
 * waiting for a parent's Save has no cards yet and is marked so in words.
 */

export type Moving = { verse: string; reference: string; from: number; to: number };

export type VerseOrderViewProps = {
  order: StudyVerseOrder;
  perDay: number;
  go: (to: string) => void;
  busy: boolean;
  /** The last move, which Undo takes back. */
  last: Moving | null;
  status: string;
  repositioning: string | null;
  place: string;
  onMove: (verse: StudyVerseOrderRow, to: number, how: string) => void;
  onUndo: () => void;
  onReposition: (verse: string | null) => void;
  onPlace: (value: string) => void;
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Arrow({ up }: { up: boolean }) {
  return (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={up ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
    </svg>
  );
}

/** What verse order shows; pure, so the tests render it from a real server payload. */
export function VerseOrderView(p: VerseOrderViewProps) {
  const { order, perDay, go } = p;
  const deck = order.deck.name;
  const decks = REMEMBRALL_PATHS.decks();
  const head = (
    <div className="ak-page-head">
      <a className="ak-link ak-back" href={decks} onClick={goTo(go, decks)}>Mazos</a>
      <p className="eyebrow">{deck}</p>
      <h1 className="ak-page-title">Orden de los versículos</h1>
    </div>
  );
  if (!order.may_change) {
    return (
      <section className="ak-page" aria-label="Orden de los versículos">
        {head}
        <section className="card ak-refuse">
          <p className="ak-refuse-line">Solo Papá o Mamá pueden cambiar el orden de los versículos.</p>
          <p className="meta">Conocés los versículos nuevos en el orden que ellos fijan, según tu número diario.</p>
        </section>
      </section>
    );
  }
  const verses = order.verses;
  const total = verses.reduce((n, v) => n + v.cards, 0);
  let start = 0;
  return (
    <section className="ak-page" aria-label="Orden de los versículos">
      {head}
      <p className="ak-ground-meta">
        {count(verses.length, 'versículo', 'versículos')} · {count(total, 'tarjeta', 'tarjetas')}
        {perDay > 0 && ` · ${Math.ceil(total / perDay)} días a ${perDay} por día`}
      </p>
      <section className="card vo-note" aria-label="Cómo funciona el orden">
        <p className="vo-lead">Todos conocen las tarjetas nuevas en este orden, según su número diario.</p>
        <p>De arriba hacia abajo, un versículo por vez; dentro de un versículo, en el orden de su pila. {deck} da <b>{perDay} tarjetas nuevas por día</b>.</p>
        {verses[0] && <p className="vo-next">Las próximas tarjetas nuevas salen de <b>{verses[0].reference}</b></p>}
      </section>
      <p className="ak-ground-meta vo-status" role="status">
        {p.status && <span>{p.status}</span>}
        {p.last && (
          <button className="ak-link" type="button" disabled={p.busy} onClick={p.onUndo}>Deshacer</button>
        )}
      </p>
      <section className="card vo-list" aria-label="Versículos en orden">
        <ol className="ak-list">
          {verses.map((v, i) => {
            const first = Math.floor(start / Math.max(perDay, 1)) + 1;
            const lastDay = Math.floor((start + v.cards - 1) / Math.max(perDay, 1)) + 1;
            start += v.cards;
            const days = v.cards === 0 || perDay === 0 ? null : first === lastDay ? `day ${first}` : `days ${first}–${lastDay}`;
            return (
              <li key={v.id} className={`ak-row vo-row${p.last?.verse === v.id ? ' is-moved' : ''}`}>
                <span className="ak-pos">{i + 1}</span>
                <div className="ak-title">
                  {v.reference}
                  {i === 0 && <span className="ak-tag">Próximas tarjetas nuevas</span>}
                  {p.last?.verse === v.id && <span className="ak-tag ok">Movido</span>}
                  {v.status === 'waiting' && <span className="ak-tag draft">Esperando a un padre</span>}
                  <span className="ak-sub">
                    <span className="vo-nw">{count(v.cards, 'tarjeta', 'tarjetas')}</span>
                    {days && <> · <span className="vo-nw">{days}</span></>}
                  </span>
                </div>
                <div className="vo-move">
                  <button className="ak-btn vo-arrow" type="button" aria-label={`Subir ${v.reference}`} disabled={p.busy || i === 0} onClick={() => p.onMove(v, i - 1, 'moved')}>
                    <Arrow up />
                  </button>
                  <button
                    className="ak-btn vo-arrow"
                    type="button"
                    aria-label={`Bajar ${v.reference}`}
                    disabled={p.busy || i === verses.length - 1}
                    onClick={() => p.onMove(v, i + 1, 'moved')}
                  >
                    <Arrow up={false} />
                  </button>
                </div>
                <div className="vo-acts">
                  {i > 0 && (
                    <button className="ak-link" type="button" aria-label={`Mover ${v.reference} al principio`} disabled={p.busy} onClick={() => p.onMove(v, 0, 'moved')}>
                      Mover al principio
                    </button>
                  )}
                  <button
                    className="ak-link"
                    type="button"
                    aria-label={`Reubicar ${v.reference}`}
                    aria-expanded={p.repositioning === v.id}
                    onClick={() => p.onReposition(p.repositioning === v.id ? null : v.id)}
                  >
                    Reubicar…
                  </button>
                </div>
                {p.repositioning === v.id && (
                  <form
                    className="vo-repos"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const n = Number(p.place);
                      if (Number.isInteger(n) && n >= 1 && n <= verses.length) p.onMove(v, n - 1, 'repositioned');
                    }}
                  >
                    <label htmlFor="vo-place">Posición inicial</label>
                    <input className="ak-input" id="vo-place" type="number" inputMode="numeric" min={1} max={verses.length} value={p.place} onChange={(e) => p.onPlace(e.target.value)} />
                    <button className="ak-btn" type="submit" disabled={p.busy}>Aceptar</button>
                    <button className="ak-link" type="button" onClick={() => p.onReposition(null)}>Cancelar</button>
                    <p className="meta">De 1 a {verses.length}. Los otros versículos mantienen su orden alrededor.</p>
                  </form>
                )}
              </li>
            );
          })}
        </ol>
        {verses.length === 0 && <p className="ak-empty">{deck} todavía no tiene versículos.</p>}
      </section>
      <p className="ak-ground-meta">Los cambios se guardan a medida que los hacés y valen para todos los que estudian {deck}. Solo los padres pueden abrir esta página.</p>
    </section>
  );
}

export function VerseOrder({ slug, go }: { slug: string; go: (to: string) => void }) {
  // The load reads the order and its per-day number together, so a remembered order shows only beside a remembered
  // number: half a seed would draw every verse's days at 0 a day.
  const [seeded] = useState(() => {
    const order = kept(() => api.studyVerseOrder(slug));
    const options = order ? kept(() => api.studyOptions(slug)) : undefined;
    return order && options ? { order, perDay: options.options.new_per_day } : null;
  });
  const [order, setOrder] = useState<StudyVerseOrder | null>(seeded?.order ?? null);
  const [perDay, setPerDay] = useState(seeded?.perDay ?? 0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Moving | null>(null);
  const [status, setStatus] = useState('');
  const [repositioning, setRepositioning] = useState<string | null>(null);
  const [place, setPlace] = useState('');
  const live = useRef(true);

  function load() {
    setLoadFailed(false);
    Promise.all([api.studyVerseOrder(slug), api.studyOptions(slug)]).then(
      ([next, options]) => {
        if (!live.current) return;
        setOrder(next);
        setPerDay(options.options.new_per_day);
      },
      () => {
        if (live.current) setLoadFailed(true);
      },
    );
  }

  useEffect(() => {
    live.current = true;
    load();
    return () => {
      live.current = false;
    };
  }, [slug]);

  function send(verse: string, reference: string, to: number, say: (moved: Moving) => string, undoing: boolean) {
    if (busy || !order) return;
    setBusy(true);
    api.studySetVerseOrder(slug, { verse_id: verse, to }).then(
      (moved) => {
        if (!live.current) return;
        setOrder({ ...order, verses: moved.verses });
        const m = { verse, reference, from: moved.from, to: moved.to };
        setLast(undoing || !moved.moved ? null : m);
        setStatus(say(m));
        setRepositioning(null);
        setBusy(false);
      },
      () => {
        if (!live.current) return;
        setStatus('Sin guardar: el cambio no llegó a la Madriguera. Probá de nuevo.');
        setBusy(false);
      },
    );
  }

  if (!order) {
    return (
      <section className="ak-page" aria-label="Orden de los versículos">
        {loadFailed ? (
          <p className="ak-failed" role="alert">
            No se cargó el orden de los versículos.{' '}
            <button className="ak-link" type="button" onClick={load}>Intentá de nuevo</button>
          </p>
        ) : (
          <p className="ak-loading" role="status">Abriendo el orden de los versículos</p>
        )}
      </section>
    );
  }
  return (
    <VerseOrderView
      order={order}
      perDay={perDay}
      go={go}
      busy={busy}
      last={last}
      status={status}
      repositioning={repositioning}
      place={place}
      onMove={(v, to, how) =>
        send(v.id, v.reference, to, (m) => `${m.reference} ${how === 'moved' ? 'se movió' : 'se reubicó'} a la posición ${m.to + 1}.${m.to === 0 ? ' Las próximas tarjetas nuevas de todos salen de ahí.' : ''}`, false)
      }
      onUndo={() => last && send(last.verse, last.reference, last.from, () => 'Cambio deshecho.', true)}
      onReposition={(verse) => {
        setRepositioning(verse);
        const at = order.verses.findIndex((v) => v.id === verse);
        setPlace(at >= 0 ? String(at + 1) : '');
      }}
      onPlace={setPlace}
    />
  );
}
