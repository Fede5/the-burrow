import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api, type MapControls, type MapDevice, type MapMusicItem } from '../api.ts';
import './map-music.css';

export type MapMusicChoice = { item: MapMusicItem; topology: string };
export function mapMusicSelectionBody(entityId: string, choice: MapMusicChoice | null, currentTopology: string, target: 'room' | 'all', includeTv: boolean) {
  return choice && choice.topology === currentTopology ? { entity_id: entityId, selection: choice.item.selection, target, topology: choice.topology, include_tv: includeTv } : null;
}
export function mapMusicDestinationLabel(device: MapDevice, includeTv: boolean): string {
  return `${device.display_name} · ${['unavailable', 'unknown', 'off'].includes(device.state) ? 'no disponible · excluido'
    : device.extra?.tv_audio ? includeTv ? 'se va a reemplazar el audio de la tele o de la entrada de línea' : 'audio de la tele o de la entrada de línea · excluido' : 'incluido'}`;
}

/** React may remove a focused catalogue item or disable a command button. Keep
 * the reader's place and recover focus inside the still-open modal before paint. */
export function captureMapMusicViewport(root: HTMLElement): () => void {
  const scroll = [root, ...root.querySelectorAll<HTMLElement>('.map-music-results')].map(element => ({ element, top: element.scrollTop, left: element.scrollLeft }));
  const active = root.ownerDocument.activeElement as HTMLElement | null;
  const focused = active && root.contains(active) ? active : null;
  return () => {
    if (!root.isConnected) return;
    const now = root.ownerDocument.activeElement;
    // Never take focus back from a deliberate action outside the modal.
    if (focused && (!now || now === root.ownerDocument.body || root.contains(now))) {
      const target = focused.isConnected && root.contains(focused) && !focused.matches(':disabled') ? focused : root;
      target.focus({ preventScroll: true });
    }
    for (const { element, top, left } of scroll) { element.scrollTop = top; element.scrollLeft = left; }
  };
}

/** Shared Map music UI consumes exactly the API used by Little Burrow. */
export function MapMusicModal({ device, onClose }: { device: MapDevice; onClose: () => void }) {
  const [controls, setControls] = useState<MapControls | null>(null);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<MapMusicItem[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [selected, setSelected] = useState<MapMusicChoice | null>(null);
  const [target, setTarget] = useState<'room' | 'all'>('room');
  const [includeTv, setIncludeTv] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [catalogueProblem, setCatalogueProblem] = useState('');
  const [visibilityRevision, setVisibilityRevision] = useState(0);
  const dialog = useRef<HTMLElement>(null);
  const action = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const controlsFlight = useRef<AbortController | null>(null);
  const viewportRestore = useRef<(() => void) | null>(null);
  function rememberViewport() {
    if (dialog.current && !viewportRestore.current) viewportRestore.current = captureMapMusicViewport(dialog.current);
  }
  useLayoutEffect(() => { const restore = viewportRestore.current; viewportRestore.current = null; restore?.(); });
  const current = controls?.devices.find(d => d.entity_id === device.entity_id);
  const mayControl = !!controls?.music.available && controls.music.speakers.includes(device.entity_id) && controls.sync.fresh && !!current && !['unknown', 'unavailable', 'off'].includes(current.state);

  useEffect(() => {
    if (selected && controls && selected.topology !== controls.music.topology) {
      rememberViewport();
      setSelected(null);
      setMessage('Cambiaron los grupos de parlantes o la reproducción. Revisá los cuartos y elegí la música de nuevo.');
    }
  }, [selected, controls?.music.topology]);

  useEffect(() => {
    alive.current = true;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus({ preventScroll: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const poll = async () => {
      if (stopped || document.visibilityState !== 'visible' || controlsFlight.current) return;
      const flight = new AbortController(); controlsFlight.current = flight;
      try {
        const data = await api.mapControls(AbortSignal.any([flight.signal, AbortSignal.timeout(8_000)]));
        if (!stopped && !flight.signal.aborted) { rememberViewport(); setControls(data); }
      } catch {
        if (!stopped && !flight.signal.aborted) {
          rememberViewport();
          setControls(previous => previous ? { ...previous, sync: { ...previous.sync, fresh: false }, music: { ...previous.music, available: false, message: 'La conexión de la casa no está al día.' } } : null);
          setMessage('La conexión de la casa no está al día.');
        }
      } finally {
        if (controlsFlight.current === flight) controlsFlight.current = null;
        if (!stopped && document.visibilityState === 'visible') timer = setTimeout(() => void poll(), 2_000);
      }
    };
    const visibility = () => {
      if (timer) clearTimeout(timer);
      if (document.visibilityState === 'hidden') {
        controlsFlight.current?.abort(); action.current?.abort();
        setControls(previous => previous ? { ...previous, sync: { ...previous.sync, fresh: false } } : null);
      } else { setVisibilityRevision(value => value + 1); void poll(); }
    };
    document.addEventListener('visibilitychange', visibility); void poll();
    return () => { alive.current = false; stopped = true; if (timer) clearTimeout(timer); controlsFlight.current?.abort(); action.current?.abort(); document.removeEventListener('visibilitychange', visibility); document.body.style.overflow = previousOverflow; if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, []);

  useEffect(() => {
    const flight = new AbortController();
    rememberViewport();
    // Keep the current page's geometry while refreshing one-shot references.
    // Its rows are disabled until the new response arrives.
    setLoading(true); setCatalogueProblem(''); setSelected(null);
    if (document.visibilityState === 'hidden') { setLoading(false); return () => flight.abort(); }
    const timer = setTimeout(() => {
      const request = query.trim() ? api.mapMusicSearch(query.trim(), offset, AbortSignal.any([flight.signal, AbortSignal.timeout(10_000)])) : api.mapMusicLibrary(offset, AbortSignal.any([flight.signal, AbortSignal.timeout(10_000)]));
      void request.then(page => {
        if (flight.signal.aborted) return;
        rememberViewport();
        setItems(page.items); setNext(page.next_offset);
      }).catch(error => { if (!flight.signal.aborted) { rememberViewport(); setItems([]); setNext(null); setCatalogueProblem(error instanceof Error ? error.message : 'La biblioteca de música no está disponible.'); } })
        .finally(() => { if (!flight.signal.aborted) { rememberViewport(); setLoading(false); } });
    }, query.trim() ? 300 : 0);
    const hide = () => { if (document.visibilityState === 'hidden') { flight.abort(); clearTimeout(timer); setLoading(false); setItems([]); setSelected(null); } };
    document.addEventListener('visibilitychange', hide);
    return () => { clearTimeout(timer); flight.abort(); document.removeEventListener('visibilitychange', hide); };
  }, [query, offset, visibilityRevision]);

  async function command(kind: 'selection' | 'play' | 'pause') {
    if (action.current || !mayControl || !controls || (kind === 'selection' && !selected)) return;
    const selectionBody = mapMusicSelectionBody(device.entity_id, selected, controls.music.topology, target, includeTv);
    if (kind === 'selection' && !selectionBody) { setSelected(null); setMessage('Cambiaron los grupos de parlantes o la reproducción. Revisá los cuartos y elegí la música de nuevo.'); return; }
    rememberViewport();
    const flight = new AbortController(); action.current = flight; setPending(true); setMessage('Revisando el parlante…');
    try {
      const signal = AbortSignal.any([flight.signal, AbortSignal.timeout(25_000)]);
      const result = kind === 'selection' ? await api.mapMusicPlay(selectionBody!, signal)
        : await api.mapMusicControl({ entity_id: device.entity_id, action: kind, topology: controls.music.topology }, signal);
      if (!alive.current) return;
      rememberViewport();
      setMessage(!result.ok ? result.message : result.message ?? (result.outcome === 'confirmed' ? 'Estado del parlante confirmado.' : result.outcome === 'partial' ? 'No se pudieron confirmar algunos cambios. Revisá los cuartos.' : 'Se mandó el comando; todavía no se confirmó la reproducción.'));
    } catch (error) {
      if (alive.current) { rememberViewport(); setMessage(error && typeof error === 'object' && 'status' in error && error.status === 409 ? 'Cambió el estado del parlante. Revisá los cuartos y elegí la música de nuevo.' : flight.signal.aborted || error instanceof DOMException ? 'No sabemos el resultado. Revisá el cuarto antes de probar de nuevo.' : error instanceof Error ? error.message : 'No sabemos el resultado.'); }
    } finally {
      action.current = null;
      if (alive.current) {
        rememberViewport();
        setPending(false);
        if (kind === 'selection') {
          setSelected(null);
          // References are single-use. Obtain a fresh page for another deliberate
          // choice; refreshing this catalogue never repeats the device command.
          setVisibilityRevision(value => value + 1);
        }
      }
    }
  }
  function keyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); }
    if (event.key !== 'Tab') return;
    const elements = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? [])];
    const first = elements[0], last = elements.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
  const speakers = controls?.music.speakers.map(id => controls.devices.find(d => d.entity_id === id)).filter((d): d is MapDevice => !!d) ?? [];
  return <div className="map-music-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="map-music-dialog" role="dialog" aria-modal="true" aria-labelledby="map-music-title" tabIndex={-1} ref={dialog} onKeyDown={keyDown}>
      <button type="button" className="map-music-close" onClick={onClose} aria-label="Cerrar la música">×</button>
      <h2 id="map-music-title">Música · {current?.display_name ?? device.display_name}</h2>
      <p>Estos controles cambian los parlantes de verdad de la casa.</p>
      <p>{current?.extra?.title ?? 'No hay canción actual'}{current?.extra?.artist ? ` · ${current.extra.artist}` : ''}</p>
      {current?.extra?.group_members && current.extra.group_members.length > 1 ? <p>Agrupado con {current.extra.group_members.map(id => speakers.find(d => d.entity_id === id)?.display_name ?? 'otro cuarto').join(', ')}. Una acción del cuarto separa primero este parlante.</p> : null}
      {!controls?.music.available ? <p role="status">{controls?.music.message ?? 'Revisando la casa…'}</p> : null}
      <div className="map-music-actions">
        <button type="button" disabled={!mayControl || pending} onClick={() => void command('play')}>Reanudar este cuarto</button>
        <button type="button" disabled={!mayControl || pending} onClick={() => void command('pause')}>Pausar este cuarto</button>
      </div>
      <label>Buscar canciones y playlists en Spotify<input value={query} maxLength={120} onChange={e => { setQuery(e.currentTarget.value); setOffset(0); }} placeholder="Dejalo vacío para ver las playlists guardadas" /></label>
      {loading ? <p role="status">Buscando música…</p> : null}
      {catalogueProblem ? <p role="alert">{catalogueProblem}</p> : null}
      {!loading && !catalogueProblem && !items.length ? <p>No se encontró nada en Spotify.</p> : null}
      <ul className="map-music-results" aria-busy={loading}>{items.map(item => <li key={item.selection}><button type="button" aria-pressed={selected?.item.selection === item.selection} onClick={() => { rememberViewport(); setSelected(controls ? { item, topology: controls.music.topology } : null); }} disabled={pending || loading || !controls}>
        <strong>{item.title}</strong><span>{item.artist ? `${item.artist} · ` : ''}{item.type}</span>
      </button></li>)}</ul>
      <div className="map-music-actions">
        {offset > 0 ? <button type="button" disabled={loading} onClick={() => setOffset(Math.max(0, offset - 20))}>Anterior</button> : null}
        {next !== null ? <button type="button" disabled={loading} onClick={() => setOffset(next)}>Más música</button> : null}
      </div>
      <label>Dónde reproducir<select value={target} disabled={pending} onChange={e => setTarget(e.currentTarget.value as 'room' | 'all')}>
        <option value="room">Este cuarto · {device.display_name}</option><option value="all">Todos los parlantes del mapa</option>
      </select></label>
      {target === 'all' ? <ul className="map-music-destinations">{speakers.map(d => <li key={d.entity_id}>{mapMusicDestinationLabel(d, includeTv)}</li>)}</ul> : null}
      <label className="map-music-tv"><input type="checkbox" checked={includeTv} disabled={pending} onChange={e => setIncludeTv(e.currentTarget.checked)} />Permitir que los parlantes elegidos reemplacen el audio de la tele</label>
      <button type="button" className="map-music-submit" disabled={!selected || !mayControl || pending || loading} onClick={() => void command('selection')}>{pending ? 'Revisando…' : `Reproducir${selected ? ` “${selected.item.title}”` : ' la música elegida'} ${target === 'all' ? 'en todos los parlantes' : 'en este cuarto'}`}</button>
      {message ? <p role="status" aria-live="polite">{message}</p> : null}
    </section>
  </div>;
}
