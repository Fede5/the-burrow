/**
 * The parents' wall settings, whether the wall may add events (run ISA
 * wall-kit, ISC-144): lane H's file, one section of
 * /wall-settings (WallSettings.tsx). A parent signed in on a phone sees
 * whether the wall's own Google account is ready, turns "the wall may add
 * events" on or off, and asks for the account to be checked now. Nothing in it
 * is reachable from the wall; the routes it calls answer a parent alone.
 */
import { useEffect, useState } from 'react';
import { call, type CalendarWallState } from '../../api.ts';
import type { WallSettingsSectionProps } from './sections.ts';

export const READY: boolean = true;

/** The wall account's state in words, as a parent reads it. */
export const WRITER_WORDS: Readonly<Record<CalendarWallState['writer']['state'], string>> = {
  not_set_up: 'Sin configurar. La pared no puede agregar eventos.',
  unchecked: 'Configurada, todavía sin revisar. Tocá Revisar ahora.',
  ready: 'Ready.',
  refused: 'Rechazada por Google. La pared no puede agregar eventos.',
  busy: 'Google estaba ocupado en la última revisión. Probá Revisar ahora en un minuto.',
};

const BASE = '/api/m/calendar/wall';

export function CalendarSection(_props: WallSettingsSectionProps) {
  const [view, setView] = useState<CalendarWallState | null>(null);
  const [busy, setBusy] = useState(false);
  const [words, setWords] = useState('');
  useEffect(() => {
    call<CalendarWallState>(BASE).then(setView, () => setWords('No se pudo llegar a La Madriguera. Probá de nuevo.'));
  }, []);
  const run = async (work: () => Promise<CalendarWallState>) => {
    setBusy(true);
    setWords('');
    try {
      setView(await work());
    } catch {
      setWords('Eso no salió. Probá de nuevo.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card wall-settings-calendar" aria-label="Agregar eventos desde la pared">
      <h1 className="page-title">Agregar eventos desde la pared</h1>
      <p>Cualquiera con un PIN familiar puede agregar un evento al calendario de Google de la familia desde la pared de la cocina. Nunca escribe en el calendario del trabajo.</p>
      {view ? (
        <>
          <h2>La cuenta de Google de la pared</h2>
          <p role="status"><b>{WRITER_WORDS[view.writer.state]}</b>{view.writer.reason ? ` ${view.writer.reason}` : ''}</p>
          <button type="button" className="btn btn-quiet" disabled={busy}
            onClick={() => void run(() => call<CalendarWallState>(`${BASE}/check`, { method: 'POST', body: '{}' }))}>Revisar ahora</button>
          <h2>La pared puede agregar eventos</h2>
          <p>
            {view.switch_on ? 'Activado.' : 'Desactivado.'}{' '}
            {view.allowed ? `Puede agregar ${view.left_this_hour} más esta hora.` : view.switch_on ? view.why_not ?? '' : ''}
          </p>
          {view.not_sure > 0 ? <p>{view.not_sure === 1 ? 'Se está' : `Se están`} verificando con Google {view.not_sure === 1 ? 'una carga' : `${view.not_sure} cargas`}.</p> : null}
          <button type="button" className="btn" aria-pressed={view.switch_on} disabled={busy}
            onClick={() => void run(() => call<CalendarWallState>(`${BASE}/switch`, { method: 'POST', body: JSON.stringify({ on: !view.switch_on }) }))}>
            {view.switch_on ? 'Desactivarlo' : 'Activarlo'}
          </button>
        </>
      ) : null}
      {words ? <p role="alert">{words}</p> : null}
    </section>
  );
}
