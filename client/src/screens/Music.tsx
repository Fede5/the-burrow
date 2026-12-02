import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api, isRefusal, type MusicBrowse, type MusicGroup, type MusicItem, type MusicPlay, type MusicQuestion, type MusicQueue, type MusicResult, type MusicRoom, type MusicRooms, type MusicSections, type Person } from '../api.ts';
import { createVolumeSender, createVolumeSettler } from '../music-volume.ts';
import { musicFailure } from '../music-errors.ts';
import { scheduleMusicSearch } from '../music-search.ts';
import '../music.css';
import { DeskMasthead } from '../desk-head.tsx';
import { Icon } from '../icons.tsx';
import { readSince, saveLanded } from '../draft.ts';
import { kept } from '../kept.ts';
import { back, forgetOpened, initialOpened, useOpened } from '../navigation.ts';

/** An album's or artist's opened level (O18): the item's id, never the item. */
type MusicCollectionLevel = string;

const labels = { track: 'Canción', album: 'Álbum', artist: 'Artista', playlist: 'Playlist' };
/** A speaker's state in words (the state itself is the server's and is compared in code, so only its display changes). */
const STATE_LABEL: Record<MusicRoom['state'], string> = { Playing: 'Reproduciendo', Paused: 'En pausa', Idle: 'Inactivo', 'TV audio': 'Audio de la tele', Offline: 'Sin conexión' };
const SECTION_LABEL: Record<string, string> = { songs: 'canciones', artists: 'artistas', albums: 'álbumes', playlists: 'playlists' };
// The transport triangles carry U+FE0E (text presentation): without it iOS
// draws ▶ and ◀ as blue emoji tiles inside the red Play disc (phone pass P6).
const PLAY = '▶︎';
const PREVIOUS = '▮◀︎';
const NEXT = '▶︎▮';
/** The round Play disc draws an icon, never a text glyph (Prayer phase 48, ISC-34). The aria-label says which. */
function PlayIcon({ pending, playing }: { pending: boolean; playing: boolean }) {
  return <Icon name={pending ? 'dots' : playing ? 'pause' : 'play'} />;
}
const clock = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
function Art({ src, title, large = false }: { src?: string | null; title: string; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return <div className={`mu-art${large ? ' mu-art-large' : ''}`}>{src && !failed ? <img src={src} alt="" onError={() => setFailed(true)} /> : <span aria-hidden="true">{title.slice(0, 2) || '♫'}</span>}</div>;
}
export function MusicBadge({ state, symbol }: { state: MusicRoom['state']; symbol: string }) {
  return <span className="mu-state" data-state={state}><span aria-hidden="true">{symbol}</span>{STATE_LABEL[state] ?? state}</span>;
}
function RoomChip({ room, onClick }: { room: MusicRoom | null; onClick: () => void }) {
  return <button className="mu-chip" title={room?.group_names.join(', ')} aria-label={room ? `Reproducir en ${room.group_names.join(', ')}` : 'Elegir un cuarto'} onClick={onClick}>♧ {room ? `${room.name}${room.members.length > 1 ? ` + ${room.members.length - 1}` : ''}` : 'Elegir cuarto'} ▾</button>;
}
export function MusicMiniPlayer({ room, pending, onOpen, onRooms, onControl }: { room: MusicRoom | null; pending: boolean; onOpen: () => void; onRooms: () => void; onControl: () => void }) {
  return <div className="mu-mini" aria-label="Minirreproductor" data-window-fixed="">
    <progress value={room?.position ?? 0} max={room?.duration || 1} aria-label="Posición de la canción" />
    <button className="mu-mini-song" onClick={onOpen} aria-label="Abrir Reproduciendo ahora"><Art src={room?.art} title={room?.title || 'Música'} /><span className="mu-text"><b>{room?.title || 'Elegí algo para escuchar'}</b><small>{room ? <>{room.symbol} {STATE_LABEL[room.state] ?? room.state}{room.artist ? ` · ${room.artist}` : ''}</> : 'Tu música, por toda la casa'}</small></span></button>
    <RoomChip room={room} onClick={onRooms} />
    <button className="mu-play" onClick={onControl} disabled={pending || !room?.playable || room.state === 'TV audio'} aria-label={pending ? 'Revisando el parlante' : room?.state === 'Playing' ? 'Pausar' : 'Reproducir'}><PlayIcon pending={pending} playing={room?.state === 'Playing'} /></button>
  </div>;
}
function Sheet({ children, label, onClose }: { children: ReactNode; label: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const focusable = () => [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? [])];
    focusable()[0]?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab') return;
      const elements = focusable(); const first = elements[0], last = elements.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); previous?.focus(); };
  }, []);
  const content = <div className="mu-overlay"><div className="mu-sheet" ref={ref} role="dialog" aria-modal="true" aria-label={label}><div className="mu-grab" />{children}</div></div>;
  // Escape the shell's stacking context so the Perch cannot paint over the sheet.
  return typeof document === 'undefined' ? content : createPortal(content, document.body);
}
export function TakeoverSheet({ question, pending, onConfirm, onCancel, message }: { question: MusicQuestion; pending: boolean; onConfirm: () => void; onCancel: () => void; message?: string }) {
  const adding = question.action === 'add';
  const owners = [...new Set(question.people.map(person => person.name))].join(' y ');
  return <Sheet label={adding ? '¿Agregar música?' : '¿Cambiar la música?'} onClose={onCancel}>
    {question.people.map((person, index) => <p className="mu-who" key={index}>{person.tv ? <>En <b>{person.room}</b> suena el <b>audio de la tele</b>.</> : <><b>{person.name}</b> está escuchando <i>{person.title || 'música'}</i> en <b>{person.room}</b>.</>}</p>)}
    {adding ? <h2>¿Agregar <i>{question.requested || 'tu música'}</i> a la música de {owners} en {question.rooms.join(' y ')}?</h2> : <h2>¿Reproducir <i>{question.requested || 'tu música'}</i> ahí en su lugar?</h2>}{question.grouped_message ? <p className="mu-note">♧ {question.grouped_message}</p> : null}
    {message ? <p role="status">{message}</p> : null}
    <button className="mu-cta" disabled={pending} onClick={onConfirm}>{pending ? 'Revisando el parlante…' : adding ? 'Agregar esta música' : 'Poner la mía'}</button>
    <button className="mu-cancel" disabled={pending} onClick={onCancel}>Cancelar</button>
  </Sheet>;
}
function Volume({ room, send, compact = false }: { room: MusicRoom; send: (value: number) => Promise<unknown>; compact?: boolean }) {
  const [value, setValue] = useState(room.volume); const changing = useRef(false); const latest = useRef(send); latest.current = send;
  const settler = useRef<ReturnType<typeof createVolumeSettler> | null>(null);
  useEffect(() => { const s = createVolumeSettler(async next => { try { return await latest.current(next); } finally { changing.current = false; } }); settler.current = s; return () => { s.dispose(); settler.current = null; }; }, [room.id]);
  useEffect(() => { if (!changing.current) setValue(room.volume); }, [room.volume]);
  return <label className={`mu-volume${compact ? ' mu-volume-compact' : ''}`}>{compact ? null : 'Volumen'} <input aria-label={`Volumen de ${room.name}`} type="range" min="0" max="1" step=".01" value={value} disabled={room.state === 'Offline'} onChange={e => { const next = Number(e.currentTarget.value); changing.current = true; setValue(next); settler.current?.change(next); }} /><output>{Math.round(value * 100)}</output></label>;
}
function Seek({ room, pending, send }: { room: MusicRoom | null; pending: boolean; send: (value: number) => void }) {
  const [value, setValue] = useState(room?.position ?? 0); const dragging = useRef(false);
  useEffect(() => { if (!dragging.current) setValue(room?.position ?? 0); }, [room?.position, room?.id]);
  const settle = (value: string) => { dragging.current = false; send(Number(value)); };
  return <label className="mu-seek">Posición de la canción<input aria-label="Posición de la canción" type="range" min="0" max={room?.duration || 1} step="1" value={Math.min(value, room?.duration || 1)} disabled={pending || !room?.playable || !room.duration} onChange={e => { const next = Number(e.currentTarget.value); dragging.current = true; setValue(next); }} onPointerUp={e => settle(e.currentTarget.value)} onKeyUp={e => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) settle(e.currentTarget.value); }} onPointerCancel={() => { dragging.current = false; setValue(room?.position ?? 0); }} /></label>;
}
export function ItemList({ items, favorites, pending, open, heart, play }: { items: MusicItem[]; favorites: MusicItem[]; pending: boolean; open: (item: MusicItem) => void; heart: (item: MusicItem, saved: boolean) => void; play: (item: MusicItem, enqueue?: MusicPlay['enqueue']) => void }) {
  const [menu, setMenu] = useState<string | null>(null);
  return <div className="mu-list">{items.map(item => {
    const saved = favorites.some(f => f.id === item.id);
    return <div className="mu-row" key={item.id}>
      <button className="mu-item" onClick={() => open(item)} disabled={pending}><Art src={item.art} title={item.title} /><span className="mu-text"><b>{item.title}</b><small>{labels[item.type]}{item.subtitle ? ` · ${item.subtitle}` : ''}</small></span></button>
      <button className="mu-icon" aria-label={saved ? `Quitar de favoritos ${item.title}` : `Guardar ${item.title}`} aria-pressed={saved} disabled={pending} onClick={() => heart(item, !saved)}>{saved ? '♥' : '♡'}</button>
      <button className="mu-icon" aria-label={`Más opciones para ${item.title}`} aria-expanded={menu === item.id} onClick={() => setMenu(menu === item.id ? null : item.id)}>•••</button>
      {menu === item.id ? <div className="mu-menu">{[['Reproducir ahora', 'replace'], ['Reproducir a continuación', 'next'], ['Agregar a lo que sigue', 'add']].map(([label, enqueue]) => <button disabled={pending} key={enqueue} onClick={() => { setMenu(null); play(item, enqueue as MusicPlay['enqueue']); }}>{label}</button>)}</div> : null}
    </div>;
  })}</div>;
}
type Run = (confirmation?: string) => Promise<MusicResult>;
export function MusicRoomNow({ room, compact = false }: { room: MusicRoom; compact?: boolean }) {
  return <p className="mu-room-song">{compact ? <>{room.title || 'Todavía no suena nada'}{room.artist ? ` · ${room.artist}` : ''}</> : <><b>{room.title || 'Todavía no suena nada'}</b>{room.artist ? <span>{room.artist}</span> : null}</>}</p>;
}
export function MusicUpNext({ queue, state }: { queue: MusicQueue | null; state: 'loading' | 'ready' | 'unavailable' }) {
  const remaining = queue ? Math.max(0, queue.items - (queue.current_item ? queue.current_index + 1 : 0)) : 0;
  return <section className="mu-up-next"><h2>Lo que sigue</h2>{state === 'loading' ? <p role="status">Revisando lo que sigue…</p> : state === 'unavailable' || !queue ? <p role="status">No se puede ver lo que sigue. Revisá la conexión de la casa.</p> : queue.source === 'spotify' ? <p>La cola está en la app de Spotify. Abrí Spotify para ver qué viene.</p> : remaining ? <>{queue.next_item ? <div className="mu-queue-row"><Art src={queue.next_item.item?.art} title={queue.next_item.name} /><div className="mu-text"><b>{queue.next_item.media_item?.name || queue.next_item.name}</b><small>{queue.next_item.item?.subtitle}</small></div></div> : <p>{remaining} {remaining === 1 ? 'canción' : 'canciones'} en la cola.</p>}{queue.next_item && remaining > 1 ? <p>{remaining - 1} más</p> : null}</> : <p>No hay canciones a continuación.</p>}</section>;
}

export function MusicRoomsSheet({ name, rooms, room, pending, message, onClose, choose, group, volume }: { name: string; rooms: MusicRoom[]; room: MusicRoom | null; pending: boolean; message?: string; onClose: () => void; choose: (room: string) => void; group: (body: MusicGroup) => void; volume: (room: string, value: number) => Promise<unknown> }) {
  const [selecting, setSelecting] = useState(false); const [selected, setSelected] = useState<string[]>(room?.members.filter(id => rooms.some(r => r.id === id && r.playable)) ?? []);
  const groups = new Map<string, MusicRoom[]>();
  for (const r of rooms) { const key = [...r.members].sort().join('|'); groups.set(key, [...(groups.get(key) ?? []), r]); }
  const row = (r: MusicRoom, grouped: boolean) => <div className="mu-room-row" key={r.id}>
    <Art src={r.art} title={r.title || r.name} /><div className="mu-room-text"><div className="mu-room-heading" role="heading" aria-level={3}><b title={r.name}>{r.name}</b><MusicBadge state={r.state} symbol={r.symbol} /></div><div className="mu-room-details">{r.reason ? <p className="mu-room-song" title={r.reason}>{r.reason}</p> : <MusicRoomNow room={r} compact />}{r.state !== 'Offline' ? <Volume compact room={r} send={value => volume(r.id, value)} /> : null}</div></div>
    {selecting ? <label className="mu-group-pick"><input aria-label={`Agrupar ${r.name}`} type="checkbox" disabled={pending || !r.playable} checked={selected.includes(r.id)} onChange={e => { const checked = e.currentTarget.checked; setSelected(current => checked ? [...current.filter(id => id !== r.id), r.id] : current.filter(id => id !== r.id)); }} /><span>Agrupar</span></label> : !grouped ? <button className="mu-room-action" disabled={pending || !r.playable} aria-pressed={r.id === room?.id} onClick={() => choose(r.id)}>{!r.playable ? 'No se llega' : r.id === room?.id ? '✓ Acá' : r.state === 'TV audio' ? 'Reemplazar el sonido de la tele' : 'Enviar'}</button> : null}
  </div>;
  return <Sheet label="Reproducir en…" onClose={onClose}><div className="mu-sheet-head"><div><h2>Reproducir en…</h2><p>Adónde va la música de {name} · 8 parlantes</p></div><button className="mu-done" onClick={onClose}>Listo</button></div>
    {message ? <p role="status">{message}</p> : null}
    <div className="mu-everywhere"><span>♧</span><div><b>En todos lados</b><small>Todos los cuartos disponibles · pregunta antes de cambiar la música</small></div><button disabled={pending || rooms.filter(r => r.playable).length < 2} onClick={() => { const all = rooms.filter(r => r.playable).map(r => r.id); group({ room: room?.playable && all.includes(room.id) ? room.id : all[0]!, rooms: all }); }}>Agrupar</button></div>
    {[...groups.entries()].map(([key, members]) => members.length > 1 ? <section className="mu-room-group" key={key}><header><b>♧ Juntos · {members.length} cuartos</b><button disabled={pending || members.some(r => !r.playable)} onClick={() => group({ room: members[0]!.id, ungroup: true })}>Desagrupar</button></header>{members.map(r => row(r, true))}<footer><span>{members[0]!.title || 'Todavía no suena nada'}</span>{!selecting ? <button className="mu-room-action" disabled={pending || members.some(r => !r.playable)} onClick={() => choose(members[0]!.id)}>Enviar</button> : null}</footer></section> : row(members[0]!, false))}
    <div className="mu-group-tools"><button aria-pressed={selecting} disabled={pending} onClick={() => setSelecting(!selecting)}>{selecting ? 'Cancelar agrupación' : 'Agrupar cuartos'}</button>{selecting ? <button disabled={pending || selected.length < 2} onClick={() => group({ room: room && selected.includes(room.id) ? room.id : selected[0]!, rooms: selected })}>Agrupar los cuartos elegidos</button> : null}</div>
  </Sheet>;
}

export function MusicNowPlaying({ room, queue, queueState, favorites, pending, rooms, control, heart }: { room: MusicRoom | null; queue: MusicQueue | null; queueState: 'loading' | 'ready' | 'unavailable'; favorites: MusicItem[]; pending: boolean; rooms: () => void; control: (action: string, value?: unknown) => Promise<unknown>; heart: (item: MusicItem, saved: boolean) => void }) {
  const queued = queue?.current_item?.item;
  const current = queued && queued.title === room?.title ? queued : room?.item;
  const saved = !!current && favorites.some(item => item.id === current.id);
  return <>
    <div className="mu-now-art"><Art src={room?.art} title={room?.title || 'Música'} large /></div>
    <div className="mu-now-title"><h2>{room?.title || 'Todavía no suena nada'}</h2><p>{room?.artist}</p><div className="mu-now-meta">{room ? <MusicBadge state={room.state} symbol={room.symbol} /> : null}<button className="mu-saved" aria-label={current ? `${saved ? 'Quitar de favoritos' : 'Guardar'} ${current.title}` : 'La canción actual no se puede guardar'} aria-pressed={saved} disabled={pending || !current} onClick={() => { if (current) heart(current, !saved); }}>{saved ? '♥ Guardada' : '♡ Guardar'}</button></div></div>
    <Seek room={room} pending={pending} send={value => { void control('seek', value); }} /><div className="mu-times"><span>{clock(room?.position || 0)}</span><span>{clock(room?.duration || 0)}</span></div>
    <div className="mu-transport"><button className="mu-icon" aria-label="Canción anterior" disabled={pending || !room?.playable} onClick={() => control('back')}>{PREVIOUS}</button><button className="mu-play mu-play-large" aria-label={room?.state === 'Playing' ? 'Pausar' : 'Reproducir'} disabled={pending || !room?.playable || room.state === 'TV audio'} onClick={() => control(room?.state === 'Playing' ? 'pause' : 'play')}><PlayIcon pending={pending} playing={room?.state === 'Playing'} /></button><button className="mu-icon" aria-label="Canción siguiente" disabled={pending || !room?.playable} onClick={() => control('next')}>{NEXT}</button></div>
    <div className="mu-toggles"><button disabled={pending || !room?.playable} onClick={() => control('shuffle', !room?.shuffle)} aria-pressed={!!room?.shuffle}>⤨ Aleatorio <b>{room?.shuffle ? 'SÍ' : 'NO'}</b></button><button disabled={pending || !room?.playable} aria-pressed={!!room && room.repeat !== 'off'} onClick={() => control('repeat', room?.repeat === 'off' ? 'all' : room?.repeat === 'all' ? 'one' : 'off')}>↻ Repetir <b>{room?.repeat === 'one' ? 'UNA' : room?.repeat === 'all' ? 'SÍ' : 'NO'}</b></button></div>
    <div className="mu-now-volume">{room ? <Volume room={room} send={value => control('volume', value)} /> : null}<RoomChip room={room} onClick={rooms} /></div>
    <MusicUpNext queue={queue} state={queueState} />
  </>;
}
export function Music({ me, go }: { me: Person; go: (path: string) => void }) {
  const [rooms, setRooms] = useState<MusicRooms>({ rooms: [], target: null });
  const [browse, setBrowse] = useState<MusicBrowse>({ favorites: [], recents: [], playlists: [] });
  const [query, setQuery] = useState(''); const [sections, setSections] = useState<MusicSections | null>(null);
  const [filter, setFilter] = useState<keyof MusicSections | 'all'>('all');
  // An album or artist reopened by a Back from another door: its level holds the item's id (fix7), found again in the
  // browse lists the store holds; one they do not hold is not reopened.
  const [reopenedCollection] = useState(() => {
    const id = initialOpened<MusicCollectionLevel>('music:collection');
    const lists = id === null ? undefined : kept(() => api.musicBrowse());
    return { id, item: lists ? [...lists.favorites, ...lists.recents, ...lists.playlists].find(item => item.id === id) ?? null : null };
  });
  const [pane, setPane] = useState<'browse' | 'now' | 'collection'>(() =>
    reopenedCollection.item !== null ? 'collection' : initialOpened<'now'>('music:now') !== null ? 'now' : 'browse');
  const [sheet, setSheet] = useState(false);
  const [collection, setCollection] = useState<MusicItem | null>(reopenedCollection.item); const [tracks, setTracks] = useState<MusicItem[]>([]); const [collectionNote, setCollectionNote] = useState(() => reopenedCollection.item ? 'Cargando canciones…' : '');
  // Opened things (CONTRACT §8.1 O17, O18): Back closes Now Playing or an album or artist to browse, as ‹ does. The
  // album or artist's level is its id; Forward finds it again in what the screen shows, or does not reopen it.
  useOpened<'now'>('music:now', pane === 'now' ? 'now' : null, (next) => setPane(next === null ? 'browse' : 'now'));
  useOpened<MusicCollectionLevel>('music:collection', pane === 'collection' ? collection?.id ?? null : null, (next) => {
    if (next === null) { setPane('browse'); return; }
    if (collection?.id === next) { setPane('collection'); return true; }   // its songs are still the ones showing
    const item = [...browse.favorites, ...browse.recents, ...browse.playlists, ...(sections ? Object.values(sections).flat() : []), ...tracks]
      .find(candidate => candidate.id === next && (candidate.type === 'album' || candidate.type === 'artist'));
    if (!item) return false;
    open(item);
    return true;
  });
  useEffect(() => { if (reopenedCollection.id !== null && reopenedCollection.item === null) forgetOpened('music:collection'); }, []);
  const [queue, setQueue] = useState<MusicQueue | null>(null); const [pending, setPending] = useState(false); const sending = useRef(false);
  const [queueState, setQueueState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const volumeSender = useRef<ReturnType<typeof createVolumeSender> | null>(null);
  const commandTime = useRef(0);
  const [message, setMessage] = useState(''); const [searching, setSearching] = useState(false);
  const [takeover, setTakeover] = useState<{ question: MusicQuestion; run: Run; confirmation: string } | null>(null);
  const mounted = useRef(true);
  const room = rooms.rooms.find(r => r.id === rooms.target) ?? null;
  useEffect(() => {
    mounted.current = true; const controller = new AbortController(); let reading = false;
    const poll = async () => { if (reading) return; reading = true; try { const view = await api.musicRooms(controller.signal); if (!controller.signal.aborted) setRooms(view); } catch (e) { if (!controller.signal.aborted) { setMessage(musicFailure('rooms', e)); setRooms(current => ({ ...current, rooms: current.rooms.map(r => ({ ...r, state: 'Offline', symbol: '⊘', playable: false, reason: 'Conexión de la casa desconocida.' })) })); } } finally { reading = false; } };
    void poll(); api.musicBrowse(controller.signal).then(result => { if (!controller.signal.aborted) setBrowse(result); }).catch(e => { if (!controller.signal.aborted) setMessage(musicFailure('browse', e)); });
    const timer = setInterval(poll, 2000);
    return () => { mounted.current = false; controller.abort(); clearInterval(timer); };
  }, [me.id]);
  useEffect(() => {
    if (!room?.playable || pane !== 'now') { setQueue(null); setQueueState('unavailable'); return; }
    setQueue(null); setQueueState('loading');
    const controller = new AbortController(); let reading = false;
    const poll = async () => { if (reading) return; reading = true; try { const result = await api.musicQueue(room.id, controller.signal); if (!controller.signal.aborted) { setQueue(result.queue); setQueueState(result.queue ? 'ready' : 'unavailable'); } } catch (e) { if (!controller.signal.aborted) { setQueue(null); setQueueState('unavailable'); setMessage(musicFailure('queue', e)); } } finally { reading = false; } };
    void poll(); const timer = setInterval(poll, 2000); return () => { controller.abort(); clearInterval(timer); };
  }, [room?.id, room?.playable, pane]);
  useEffect(() => {
    if (!query.trim()) { setSections(null); setSearching(false); return; }
    setSearching(true); setSections(null);
    return scheduleMusicSearch(query, (value, signal) => {
      api.musicSearch(value, signal).then(result => { if (!signal.aborted) { setSections(result.sections); if (result.message) setMessage(result.message); } })
        .catch(error => { if (!signal.aborted) setMessage(musicFailure('search', error)); })
        .finally(() => { if (!signal.aborted) setSearching(false); });
    });
  }, [query]);
  const execute = async (run: Run, confirmation?: string) => {
    if (sending.current) return;
    sending.current = true; commandTime.current = Date.now(); setPending(true); setMessage('Revisando el parlante…');
    try {
      const result = await run(confirmation); if (!mounted.current) return;
      if ('ok' in result) { setMessage(result.message); return; }
      if (result.outcome === 'takeover') { setTakeover({ question: result.question, confirmation: result.confirmation, run }); setMessage(''); return; }
      setTakeover(null); setMessage(result.outcome === 'confirmed' ? 'Confirmado por el parlante.' : result.message || 'Resultado del parlante desconocido.');
      const [view, next] = await Promise.all([api.musicRooms(), api.musicBrowse()]); if (mounted.current) { setRooms(view); setBrowse(next); }
    } catch (error) { if (mounted.current) setMessage(musicFailure('command', error)); }
    finally { sending.current = false; if (mounted.current) setPending(false); }
  };
  if (!volumeSender.current) volumeSender.current = createVolumeSender(
    () => ({ active: mounted.current, pending: sending.current, commandAt: commandTime.current }),
    (target, value) => execute(() => api.musicControl({ room: target, action: 'volume', value })),
  );
  const play = (item: MusicItem, enqueue: MusicPlay['enqueue'] = 'replace', shuffle = false) => {
    if (!room?.playable) { setMessage(room?.reason || 'Primero elegí un cuarto.'); setSheet(true); return; }
    void execute(confirmation => api.musicPlay({ room: room.id, item, enqueue, shuffle, confirmation }));
  };
  const control = async (action: string, value?: unknown, target = room?.id) => {
    if (!target) return;
    if (action === 'volume') return volumeSender.current!(target, Number(value));
    await execute(() => api.musicControl({ room: target, action, value }));
  };
  const heart = async (item: MusicItem, saved: boolean) => {
    if (sending.current) return; sending.current = true; setPending(true);
    try { const result = await api.musicHeart(item, saved); if (mounted.current) setBrowse(current => ({ ...current, favorites: result.favorites })); }
    catch (error) { if (mounted.current) setMessage(musicFailure('heart', error)); }
    finally { sending.current = false; if (mounted.current) setPending(false); }
  };
  const open = (item: MusicItem) => {
    if (item.type !== 'album' && item.type !== 'artist') { play(item); return; }
    setCollection(item); setTracks([]); setPane('collection'); setCollectionNote('Cargando canciones…');
  };
  useEffect(() => {
    if (!collection) return; const controller = new AbortController();
    api.musicCollection(collection, controller.signal).then(result => { if (!controller.signal.aborted) { setTracks(result.tracks); setCollectionNote(result.message); } }).catch(e => { if (!controller.signal.aborted) setCollectionNote(musicFailure('collection', e)); });
    return () => controller.abort();
  }, [collection]);
  const items = (list: MusicItem[]) => <ItemList items={list} favorites={browse.favorites} pending={pending} open={open} heart={heart} play={play} />;
  const tiles = (list: MusicItem[]) => <div className="mu-tiles">{list.map(item => <button className="mu-tile" key={item.id} disabled={pending} onClick={() => open(item)}><Art src={item.art} title={item.title} /><b>{item.title}</b><small>{labels[item.type]}{item.subtitle ? ` · ${item.subtitle}` : ''}</small></button>)}</div>;
  const group = (body: MusicGroup) => void execute(confirmation => api.musicGroup({ ...body, confirmation }));
  const heading = pane === 'now' ? 'Reproduciendo ahora' : pane === 'collection' ? labels[collection?.type ?? 'album'] : query ? 'Búsqueda' : 'Música';
  // The desk masthead sits beside the page root, not inside it: Music's own
  // paragraph type would otherwise restyle the shared masthead's lines.
  return <><DeskMasthead heading={heading} title="Música" sub={heading === 'Música' ? 'Tu música, por toda la casa' : heading} /><main className="mu-music">
    <header className="mu-top"><button className="mu-icon" aria-label={pane === 'browse' ? 'Volver al inicio' : 'Volver a explorar'} onClick={() => pane === 'browse' ? back('/', go) : setPane('browse')}>‹</button></header>
    <p className="mu-feedback" role="status" aria-live="polite">{message || browse.message || ''}</p>
    {pane === 'browse' ? <>
      <label className="mu-search">⌕ <input aria-label="Buscar canciones, artistas, álbumes, playlists" placeholder="Canciones, artistas, álbumes, playlists" maxLength={120} value={query} onChange={e => { const value = e.currentTarget.value; setQuery(value); }} /><button onClick={() => setQuery('')}>Borrar</button></label>
      {query ? <><div className="mu-filters">{(['all', 'songs', 'artists', 'albums', 'playlists'] as const).map(key => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{key === 'all' ? 'Todo' : (SECTION_LABEL[key] ?? key)[0]!.toUpperCase() + (SECTION_LABEL[key] ?? key).slice(1)}</button>)}</div>{searching ? <p role="status">Buscando en Spotify…</p> : sections ? Object.entries(sections).filter(([key]) => filter === 'all' || key === filter).map(([key, list]) => <section key={key}><h2>{SECTION_LABEL[key] ?? key}</h2>{list.length ? items(list) : <p>No se encontraron {SECTION_LABEL[key] ?? key}.</p>}</section>) : null}</>
        : <><section><h2>Mis favoritos ♡</h2>{browse.favorites.length ? tiles(browse.favorites) : <p>Tocá el corazón de algo para guardarlo acá.</p>}</section><section><h2>Escuchado hace poco</h2>{browse.recents.length ? tiles(browse.recents) : <p>Lo último que escuches va a aparecer acá.</p>}</section><section><h2>Playlists de la familia</h2>{browse.playlists.length ? items(browse.playlists) : <p>Todavía no hay playlists de Spotify guardadas.</p>}</section></>}
    </> : pane === 'collection' && collection ? <>
      <div className="mu-collection"><Art src={collection.art} title={collection.title} large /><div><small>{labels[collection.type]}</small><h2>{collection.title}</h2><p>{collection.subtitle}</p></div></div>
      <div className="mu-actions"><button className="mu-primary" disabled={pending} onClick={() => play(collection)}>{PLAY} Reproducir</button><button disabled={pending} onClick={() => play(collection, 'replace', true)}>⤨ Aleatorio</button><button aria-pressed={browse.favorites.some(f => f.id === collection.id)} disabled={pending} onClick={() => heart(collection, !browse.favorites.some(f => f.id === collection.id))}>♡ {browse.favorites.some(f => f.id === collection.id) ? 'Guardado' : 'Guardar'}</button></div>
      <p>{collectionNote}</p>{items(tracks)}
    </> : <>
      <MusicNowPlaying room={room} queue={queue} queueState={queueState} favorites={browse.favorites} pending={pending} rooms={() => setSheet(true)} control={control} heart={heart} />
    </>}
    <MusicMiniPlayer room={room} pending={pending} onOpen={() => setPane('now')} onRooms={() => setSheet(true)} onControl={() => control(room?.state === 'Playing' ? 'pause' : 'play')} />
    {sheet && !takeover ? <MusicRoomsSheet name={me.name} rooms={rooms.rooms} room={room} pending={pending} message={message} onClose={() => setSheet(false)} choose={async id => { if (sending.current) return; sending.current = true; setPending(true); try { await api.musicTarget(id); const next = await api.musicRooms(); if (mounted.current) { setRooms(next); setSheet(false); } } catch (error) { if (mounted.current) setMessage(musicFailure('target', error)); } finally { sending.current = false; if (mounted.current) setPending(false); } }} group={group} volume={(target, value) => control('volume', value, target)} /> : null}
    {takeover ? <TakeoverSheet question={takeover.question} pending={pending} message={message} onConfirm={() => execute(takeover.run, takeover.confirmation)} onCancel={() => { if (!pending) { setTakeover(null); setMessage('Cancelado. Tus cuartos quedaron como estaban.'); } }} /> : null}
  </main></>;
}

/** `measure`: Today records the card's height (smooth pass CONTRACT.md §3.3) for the empty card it shows while the
 *  speakers' state is withheld from a kept /api/home. */
export function MusicHomeCard({ initial, go, measure }: { initial: { room: MusicRoom | null }; go: (path: string) => void; measure?: (el: HTMLElement | null) => void }) {
  const [room, setRoom] = useState(initial.room); const [pending, setPending] = useState(false); const sending = useRef(false); const [message, setMessage] = useState('');
  useEffect(() => { const controller = new AbortController(); let reading = false; const poll = async () => { if (reading) return; reading = true; try { const view = await api.musicRooms(controller.signal); if (!controller.signal.aborted) { setRoom(view.rooms.find(r => r.id === view.target) ?? null); setMessage(''); } } catch (error) { if (!controller.signal.aborted) { setMessage(musicFailure('rooms', error)); setRoom(current => current ? { ...current, state: 'Offline', symbol: '⊘', playable: false, reason: 'Conexión de la casa desconocida.' } : null); } } finally { reading = false; } }; void poll(); const timer = setInterval(poll, 2000); return () => { clearInterval(timer); controller.abort(); }; }, []);
  const control = async () => { if (sending.current || !room?.playable) return; sending.current = true; setPending(true); try { const result = await api.musicControl({ room: room.id, action: room.state === 'Playing' ? 'pause' : 'play' }); setMessage('outcome' in result && result.outcome === 'confirmed' ? 'Confirmado por el parlante.' : 'Resultado del parlante desconocido.'); } catch (error) { setMessage(musicFailure('command', error)); } finally { sending.current = false; setPending(false); } };
  return <section className="mu-home" ref={measure}><header><h2>♫ Música</h2>{room ? <MusicBadge state={room.state} symbol={room.symbol} /> : null}</header><div className="mu-home-row"><Art src={room?.art} title={room?.title || 'Música'} /><div className="mu-text"><h3>{room?.title || 'Tu música está lista'}</h3><p>{room?.artist}</p><p className="mu-home-room" title={room?.group_names.join(', ')}>♧ {room ? `${room.name}${room.members.length > 1 ? ` + ${room.members.length - 1}` : ''}` : 'Elegir un cuarto'}</p></div><button className="mu-play" aria-label={room?.state === 'Playing' ? 'Pausar' : 'Reproducir'} disabled={pending || !room?.playable || room.state === 'TV audio'} onClick={control}><PlayIcon pending={pending} playing={room?.state === 'Playing'} /></button></div><footer><span>{message || (room ? `${STATE_LABEL[room.state] ?? room.state} a los ${clock(room.position)}` : '')}</span><button onClick={() => go('/music')}>Abrir Música ›</button></footer></section>;
}

export function MusicKeeperArea() {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.musicKeeper>> | null>(() => kept(() => api.musicKeeper()) ?? null); const [message, setMessage] = useState(''); const [pending, setPending] = useState(false);
  // An answer to a read sent before the last saved speaker never lands: it is read again (draft.ts).
  const saves = useRef(0);
  useEffect(() => { let current = true; readSince(saves, () => api.musicKeeper()).then(value => { if (current) setData(value); }).catch(error => { if (!current) return; if (isRefusal(error)) setData(null); setMessage(musicFailure('keeper', error)); }); return () => { current = false; }; }, []);
  return <section className="mu-keeper"><h2>Música · parlantes de cada casa</h2><p>La primera vez usa su parlante de siempre. Después usa el último cuarto que eligieron.</p><p role="status">{message}</p>{data?.people.map(person => <label key={person.id}>{person.name}<select aria-label={`Parlante de ${person.name}`} value={person.room ?? ''} disabled={pending} onChange={async e => { const room = e.currentTarget.value; if (!room) return; setPending(true); try { await api.musicHomeSpeaker(person.id, room); saveLanded(saves); setData(await api.musicKeeper()); setMessage('Parlante guardado.'); } catch (error) { setMessage(musicFailure('keeper', error)); } finally { setPending(false); } }}><option value="">Elegí un parlante</option>{Object.entries(data.rooms).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>)}</section>;
}
