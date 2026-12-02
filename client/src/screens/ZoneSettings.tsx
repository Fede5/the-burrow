import { useEffect, useRef, useState } from 'react';
import type { ZoneSettings } from '../api.ts';
import type { TaskTransport } from '../tasks-client.ts';

/**
 * ZONE MODE settings in the Tasks Keeper's desk (Phase 48, C25): how long a
 * session runs, the music, and the ten lines Pat says, in the desk's own form
 * style (`.tasks-field`, `.tasks-main`). Parents only: the server answers 403
 * to anyone else, and this section stays closed until it has the settings.
 */
export const ZONE_LINE_LABELS: [keyof ZoneSettings['lines'], string][] = [
  ['start', 'Cuando empieza'],
  ['finished', 'Cuando un chico termina'],
  ['fifteen', 'Mitad del tiempo'],
  ['five', 'Faltan cinco minutos'],
  ['one', 'Última llamada, falta un minuto'],
  ['sweep', 'Todas las zonas listas (el barrido)'],
  ['buzzer', 'Se acabó el tiempo (la chicharra)'],
  ['extend', 'Cinco minutos más'],
  ['stop', 'Detenido'],
  ['restart', 'Empezado de nuevo'],
];

type Draft = { minutes: string; music: string; lines: ZoneSettings['lines'] };
const draftOf = (s: ZoneSettings): Draft => ({ minutes: String(s.minutes), music: s.music ?? '', lines: { ...s.lines } });

/** Only what changed is sent; an empty music field is sent as null (voice and lights only). */
export function zoneSettingsPatch(saved: ZoneSettings, draft: Draft): Partial<ZoneSettings> | string {
  const patch: Partial<ZoneSettings> = {};
  const minutes = Number(draft.minutes);
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 120) return 'Los minutos tienen que ser un número entero de 5 a 120.';
  if (minutes !== saved.minutes) patch.minutes = minutes;
  const music = draft.music.trim() || null;
  if (music !== saved.music) patch.music = music;
  const lines: Partial<ZoneSettings['lines']> = {};
  for (const [key] of ZONE_LINE_LABELS) {
    const value = draft.lines[key].trim();
    if (!value) return 'Cada línea necesita algunas palabras.';
    if (value !== saved.lines[key]) lines[key] = value;
  }
  if (Object.keys(lines).length) patch.lines = lines as ZoneSettings['lines'];
  return patch;
}

export function ZoneSettingsSection({ request }: { request: TaskTransport }) {
  const [saved, setSaved] = useState<ZoneSettings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    request<ZoneSettings>('/zone-mode/settings').then(value => { if (mounted.current) { setSaved(value); setDraft(draftOf(value)); } }).catch(() => undefined);
    return () => { mounted.current = false; };
  }, [request]);
  if (!saved || !draft) return null;
  const save = async () => {
    const patch = zoneSettingsPatch(saved, draft);
    if (typeof patch === 'string') { setMessage(patch); return; }
    if (!Object.keys(patch).length) { setMessage('No cambió nada.'); return; }
    setBusy(true); setMessage('');
    try {
      const value = await request<ZoneSettings>('/zone-mode/settings', 'PATCH', patch);
      if (!mounted.current) return;
      setSaved(value); setDraft(draftOf(value)); setMessage('Se guardaron los ajustes del modo zonas.');
    } catch (error) {
      if (mounted.current) setMessage(error instanceof Error ? error.message : 'No se pudieron guardar los ajustes.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <details className="card zone-settings">
      <summary className="label">Modo zonas · minutos, música y lo que dice Pat</summary>
      <form className="tasks-form" onSubmit={e => { e.preventDefault(); void save(); }}>
        <label className="tasks-field">Cuántos minutos
          <input type="number" inputMode="numeric" min={5} max={120} step={1} required value={draft.minutes} disabled={busy}
            onChange={e => { const minutes = e.currentTarget.value; setDraft(d => d && { ...d, minutes }); }} />
        </label>
        <label className="tasks-field">Música (el nombre de una playlist o un link)
          <input type="text" maxLength={500} value={draft.music} disabled={busy} placeholder="Todavía nada"
            onChange={e => { const music = e.currentTarget.value; setDraft(d => d && { ...d, music }); }} />
          <span className="tasks-meta">Vacío significa solo voz y luces.</span>
        </label>
        <fieldset className="tasks-field">
          <legend className="label">Lo que dice Pat</legend>
          <p className="tasks-meta">{'{name}'} es el chico que terminó, {'{minutes}'} los minutos, {'{open}'} quién todavía tiene qué zonas.</p>
          {ZONE_LINE_LABELS.map(([key, label]) => (
            <label className="tasks-field" key={key}>{label}
              <input type="text" maxLength={400} required value={draft.lines[key]} disabled={busy}
                onChange={e => { const value = e.currentTarget.value; setDraft(d => d && { ...d, lines: { ...d.lines, [key]: value } }); }} />
            </label>
          ))}
        </fieldset>
        <button className="btn tasks-main" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar modo zonas'}</button>
        <p className="tasks-meta" role="status">{message}</p>
      </form>
    </details>
  );
}
