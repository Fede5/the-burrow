/**
 * The parents' wall settings, the countdowns a parent adds, removes or hides
 * (run ISA wall-kit F4, ISC-35): lane D4's file, one section
 * of /wall-settings (WallSettings.tsx). A parent signed in on a phone sets it
 * here; nothing in it is reachable from the wall.
 *
 * The approved mockup (beats-9-parents.html, screens 9 and 10): every
 * countdown coming, nearest first, each with its date tile, its name, the time
 * left and where it came from in words, and Remove for one a parent or Pat
 * added or Hide for one that came by itself (Show brings a hidden one back).
 * "Add a countdown" opens the second screen: tap something already on the
 * calendar, or type a name and pick a day.
 */
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api.ts';
import { createAnswerOrder } from '../../answer-order.ts';
import { houseDay } from '../../wall/home/header.ts';
import type { WallSettingsSectionProps } from './sections.ts';
import { countdownsApi, dayTile, dayWords, fromWords, lastDay, type CountdownsPage } from './countdowns-api.ts';
import './countdowns.css';

export const READY: boolean = true;

type Row = CountdownsPage['countdowns'][number];

/** The row action's word, for display only (the action itself is compared in code). */
const ACTION_WORDS: Record<'Remove' | 'Show' | 'Hide', string> = { Remove: 'Quitar', Show: 'Mostrar', Hide: 'Ocultar' };

function message(error: unknown): string {
  return error instanceof ApiError || error instanceof Error ? error.message : 'Eso no se guardó. Probá de nuevo.';
}

function BackButton({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button type="button" className="wsc-back" aria-label={label} onClick={onBack}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
  );
}

/** One countdown: its day, its name, the time left, where it came from, and what a parent may do with it. */
export function CountdownRow({ row, busy, onRemove, onHide, onShow }: {
  row: Row;
  busy: boolean;
  onRemove: (id: string) => void;
  onHide: (id: string) => void;
  onShow: (id: string) => void;
}) {
  const tile = dayTile(row.date);
  const action = !row.auto ? 'Remove' : row.hidden ? 'Show' : 'Hide';
  return (
    <div className="wsc-row" data-countdown-row={row.id} data-hidden={row.hidden ? 'true' : undefined}>
      <span className="wsc-tile" aria-hidden="true"><i>{tile.month}</i><b>{tile.day}</b></span>
      <span className="wsc-tx">
        <b>{row.label}</b>
        <span className="wsc-left">{row.words}</span>
        <span>{fromWords(row)}</span>
      </span>
      <button
        type="button"
        className="wsc-act"
        disabled={busy}
        aria-label={`${ACTION_WORDS[action]} ${row.label}`}
        onClick={() => (action === 'Remove' ? onRemove(row.id) : action === 'Hide' ? onHide(row.id) : onShow(row.id))}
      >
        {ACTION_WORDS[action]}
      </button>
    </div>
  );
}

/** Screen 10: something on the calendar, or a name and a day. */
export function AddCountdown({ page, busy, problem, onAddEvent, onAddDate, onBack }: {
  page: CountdownsPage;
  busy: boolean;
  problem: string | null;
  onAddEvent: (id: string) => void;
  onAddDate: (name: string, day: string) => void;
  onBack: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [day, setDay] = useState('');
  const typed = name.trim() !== '' && day !== '';
  const ready = picked !== null || typed;
  return (
    <section className="wsc" aria-label="Agregar una cuenta regresiva">
      <div className="wsc-bar">
        <BackButton label="Volver a Cuentas regresivas" onBack={onBack} />
        <div className="wsc-title"><h1>Agregar una cuenta regresiva</h1><p>para cualquier cosa que se viene</p></div>
      </div>
      <div className="wsc-card">
        <p className="wsc-label">En el calendario</p>
        {page.events.length === 0 ? (
          <p className="wsc-note">No hay nada en el calendario en los próximos 60 días que no esté ya en cuenta regresiva.</p>
        ) : page.events.map((event) => (
          <button
            key={event.id}
            type="button"
            className="wsc-pick"
            aria-pressed={picked === event.id}
            disabled={busy}
            data-countdown-event={event.id}
            onClick={() => { setPicked(picked === event.id ? null : event.id); setName(''); setDay(''); }}
          >
            <span className="wsc-radio" aria-hidden="true" />
            <span className="wsc-tx"><b>{event.title}</b><span>{dayWords(event.date)}{picked === event.id ? ' · elegido' : ''}</span></span>
          </button>
        ))}
      </div>
      <p className="wsc-or">o</p>
      <div className="wsc-card">
        <label className="wsc-field-label" htmlFor="wsc-name">Nombre</label>
        <input
          id="wsc-name" className="wsc-field" type="text" value={name} maxLength={40} autoComplete="off" autoCapitalize="sentences"
          disabled={busy} placeholder="Viaje al lago" onChange={(event) => { const value = event.currentTarget.value; setName(value); setPicked(null); }}
        />
        <label className="wsc-field-label" htmlFor="wsc-day">Día</label>
        <input
          id="wsc-day" className="wsc-field" type="date" value={day} min={page.today} max={lastDay(page.today)}
          disabled={busy} onChange={(event) => { const value = event.currentTarget.value; setDay(value); setPicked(null); }}
        />
      </div>
      <button
        type="button"
        className="wsc-go"
        disabled={busy || !ready}
        onClick={() => { if (picked !== null) onAddEvent(picked); else if (typed) onAddDate(name, day); }}
      >
        Agregar esta cuenta regresiva
      </button>
      {problem ? <p className="wsc-problem" role="alert">{problem}</p> : null}
      <p className="wsc-said">O decí "Hey Pat, cuenta regresiva hasta" y su nombre.</p>
    </section>
  );
}

export function CountdownsSection({ go }: WallSettingsSectionProps) {
  const [page, setPage] = useState<CountdownsPage | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const order = useRef(createAnswerOrder()).current;
  const mounted = useRef(true);
  const fetchedDay = useRef<string | null>(null);
  const busyRef = useRef(false);
  busyRef.current = busy;

  /** Every answer, read or write, lands through one order: an older answer never replaces a newer one. */
  const land = async (send: () => Promise<CountdownsPage>): Promise<string | null> => {
    const asked = order.ask();
    const requestDay = houseDay(new Date());
    setBusy(true);
    try {
      const answer = await send();
      if (mounted.current && order.show(asked)) {
        fetchedDay.current = requestDay;
        setPage(answer);
        setFailed(null);
      }
      return null;
    } catch (error) {
      return message(error);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  /** Re-read once the house crosses midnight while the page stayed open. */
  const refreshIfNewDay = () => {
    const today = houseDay(new Date());
    if (fetchedDay.current === null || today === fetchedDay.current || busyRef.current) return;
    void land(() => countdownsApi.page()).then((refused) => {
      if (refused && mounted.current) setProblem(refused);
    });
  };

  const change = (send: () => Promise<CountdownsPage>, after?: () => void) => {
    setProblem(null);
    void land(send).then((refused) => {
      if (!mounted.current) return;
      setProblem(refused);
      if (!refused) after?.();
    });
  };

  useEffect(() => {
    mounted.current = true;
    void land(() => countdownsApi.page()).then((refused) => { if (refused && mounted.current) setFailed(refused); });
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return () => { mounted.current = false; };
    }
    const onFocus = () => refreshIfNewDay();
    const onVisible = () => { if (document.visibilityState === 'visible') refreshIfNewDay(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mounted.current = false;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (page && adding) {
    return (
      <AddCountdown
        page={page}
        busy={busy}
        problem={problem}
        onBack={() => { refreshIfNewDay(); setAdding(false); setProblem(null); }}
        onAddEvent={(id) => change(() => countdownsApi.addEvent(id), () => setAdding(false))}
        onAddDate={(name, day) => change(() => countdownsApi.addDate(name, day), () => setAdding(false))}
      />
    );
  }

  return (
    <section className="wsc" aria-label="Cuentas regresivas">
      <div className="wsc-bar">
        <BackButton label="Volver a la pared de la cocina" onBack={() => go('/wall-settings')} />
        <div className="wsc-title"><h1>Cuentas regresivas</h1><p>la más cercana se ve en la pared</p></div>
      </div>
      {!page ? (
        <p className="wsc-status" role="status">{failed ?? 'Abriendo las cuentas regresivas…'}</p>
      ) : (
        <>
          <button type="button" className="wsc-go" disabled={busy} onClick={() => { refreshIfNewDay(); setAdding(true); setProblem(null); }}>Agregar una cuenta regresiva</button>
          <div className="wsc-card">
            {page.countdowns.length === 0 ? <p className="wsc-note">Todavía no hay nada en cuenta regresiva.</p> : page.countdowns.map((row) => (
              <CountdownRow
                key={row.id}
                row={row}
                busy={busy}
                onRemove={(id) => change(() => countdownsApi.remove(id))}
                onHide={(id) => change(() => countdownsApi.hide(id))}
                onShow={(id) => change(() => countdownsApi.show(id))}
              />
            ))}
          </div>
          {problem ? <p className="wsc-problem" role="alert">{problem}</p> : null}
          <p className="wsc-foot">Una cuenta regresiva desaparece al día siguiente de su fecha. Los cumpleaños muestran los días que faltan, nunca la edad.</p>
        </>
      )}
    </section>
  );
}
