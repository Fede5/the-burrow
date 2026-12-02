import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MusicBadge, MusicMiniPlayer, MusicRoomNow, MusicUpNext, TakeoverSheet, MusicRoomsSheet, MusicNowPlaying } from '../client/src/screens/Music.tsx';
import { createVolumeSender, createVolumeSettler } from '../client/src/music-volume.ts';

test('the mini-player names the whole group, states carry words and symbols, and takeover offers confirm/cancel', () => {
  const room: any = { id: 'media_player.starter_kitchen', name: 'Kitchen', state: 'Playing', symbol: '▥', title: 'Fixture song', artist: 'Fixture artist', members: ['kitchen', 'study'], group_names: ['Kitchen', 'Study'], position: 30, duration: 120, playable: true };
  const html = renderToStaticMarkup(<MusicMiniPlayer room={room} pending={false} onOpen={() => {}} onRooms={() => {}} onControl={() => {}} />);
  expect(html).toContain('Kitchen + 1'); expect(html).toContain('title="Kitchen, Study"'); expect(html).toContain('Fixture song'); expect(html).toContain('Pausar');
  for (const [state, symbol] of [['Playing', '▥'], ['Paused', 'Ⅱ'], ['Idle', '○'], ['TV audio', '▣'], ['Offline', '⊘']]) {
    const badge = renderToStaticMarkup(<MusicBadge state={state as any} symbol={symbol} />); expect(badge).toContain({ Playing: 'Reproduciendo', Paused: 'En pausa', Idle: 'Inactivo', 'TV audio': 'Audio de la tele', Offline: 'Sin conexión' }[state as string]!); expect(badge).toContain(symbol);
  }
  const sheet = renderToStaticMarkup(<TakeoverSheet question={{ people: [{ room: 'Kitchen', name: 'Leo', title: 'Fixture song', tv: false }], rooms: ['Kitchen', 'Study'], grouped_message: 'Both rooms switch.' }} pending={false} onConfirm={() => {}} onCancel={() => {}} />);
  expect(sheet).toContain('Leo'); expect(sheet).toContain('Both rooms switch.'); expect(sheet).toContain('Poner la mía'); expect(sheet).toContain('Cancelar');
});

test('unread queues say checking or unavailable, confirmed empty queues say empty, and room song/artist are visible text', () => {
  const show = (queue: any, state: 'loading' | 'ready' | 'unavailable') => renderToStaticMarkup(<MusicUpNext queue={queue} state={state} />);
  expect(show(null, 'loading')).toContain('Revisando lo que sigue');
  expect(show(null, 'loading')).not.toContain('No hay canciones a continuación');
  expect(show(null, 'unavailable')).toContain('No se puede ver lo que sigue');
  expect(show(null, 'unavailable')).not.toContain('No hay canciones a continuación');
  expect(show({ source: 'ma', items: 0, current_index: 0, current_item: null, next_item: null }, 'ready')).toContain('No hay canciones a continuación');
  expect(show({ source: 'ma', items: 1, next_item: { queue_item_id: 'first', name: 'First queued song' }, current_index: -1, current_item: null }, 'ready')).toContain('First queued song');
  const counted = show({ source: 'ma', items: 95, current_index: 0, current_item: { queue_item_id: 'now' }, next_item: { queue_item_id: 'next', name: 'Captured next song' } }, 'ready');
  expect(counted).toContain('Captured next song'); expect(counted).toContain('93 más'); expect(counted).toContain('mu-up-next');
  expect(show({ source: 'spotify', items: 0, current_item: null }, 'ready')).toContain('La cola está en la app de Spotify');
  const room = renderToStaticMarkup(<MusicRoomNow room={{ title: 'Visible fixture song', artist: 'Visible fixture artist' } as any} />);
  expect(room).toContain('Visible fixture song'); expect(room).toContain('Visible fixture artist');
});

test('a collection addition asks in adding words and offers Add this music and Cancel', () => {
  const html = renderToStaticMarkup(<TakeoverSheet question={{ action: 'add', requested: 'Jesus Loves', people: [{ room: 'Kitchen', name: 'Leo', title: 'Fixture song', tv: false }], rooms: ['Kitchen'], grouped_message: null }} pending={false} onConfirm={() => {}} onCancel={() => {}} />);
  const words = html.replace(/<[^>]+>/g, '').replaceAll('&#x27;', "'");
  expect(words).toContain('¿Agregar Jesus Loves a la música de Leo en Kitchen?');
  expect(html).toContain('Agregar esta música'); expect(html).toContain('Cancelar');
  expect(html).not.toContain('Poner la mía'); expect(html).not.toContain('ahí en su lugar');
  expect(html).toContain('aria-label="¿Agregar música?"');
});

test('Rooms has one block per group, compact inline volumes, one group Send, Everywhere, and Done', () => {
  const base: any = { title: 'Song', artist: 'Artist', art: null, volume: .3, state: 'Playing', symbol: '▥', playable: true, reason: null };
  const grouped = ['kitchen', 'study'].map(id => ({ ...base, id, name: id === 'kitchen' ? 'Kitchen' : 'Study', members: ['kitchen', 'study'], group_names: ['Kitchen', 'Study'] }));
  const rooms = [...grouped, { ...base, id: 'tv', name: 'TV Speaker', state: 'TV audio', members: ['tv'], group_names: ['TV Speaker'] }, { ...base, id: 'offline', name: 'Littles', state: 'Offline', playable: false, members: ['offline'], group_names: ['Littles'] }];
  const html = renderToStaticMarkup(<MusicRoomsSheet name="Nora" rooms={rooms} room={grouped[0]} pending={false} message="That room could not be selected." onClose={() => {}} choose={() => {}} group={() => {}} volume={async () => {}} />);
  expect(html).toContain('Reproducir en…'); expect(html).toContain('Adónde va la música de Nora · 8 parlantes'); expect(html).toContain('Listo');
  expect(html.match(/Juntos · 2 cuartos/g)).toHaveLength(1); expect(html.match(/mu-room-row/g)).toHaveLength(4);
  expect(html).toContain('Desagrupar'); expect(html).toContain('En todos lados'); expect(html).toContain('Agrupar cuartos');
  expect(html).toContain('Song'); expect(html).toContain('Artist');
  expect(html).toContain('That room could not be selected.');
  expect(html).toContain('Reemplazar el sonido de la tele'); expect(html).toContain('No se llega'); expect(html).not.toContain('Agrupar este cuarto');
  expect(html.match(/>Enviar</g)).toHaveLength(1); expect(html.match(/mu-volume-compact/g)).toHaveLength(3);
  const headings = [...html.matchAll(/role="heading" aria-level="3">([\s\S]*?)<\/div>/g)];
  expect(headings).toHaveLength(4);
  expect(headings[0]![1]).toContain('Kitchen'); expect(headings[0]![1]).toContain('Reproduciendo');
  expect(headings[2]![1]).toContain('TV Speaker'); expect(headings[2]![1]).toContain('Audio de la tele');
});

test('Now Playing exposes Saved, boxed ON/OFF toggles, a short room chip beside volume, and the cream queue', () => {
  const item: any = { id: 'spotify:track:1234567890123456789012', type: 'track', title: 'Song', subtitle: 'Artist', art: null };
  const room: any = { id: 'kitchen', name: 'Kitchen', title: 'Song', artist: 'Artist', state: 'Playing', symbol: '▥', playable: true, duration: 120, position: 15, volume: .3, members: ['kitchen','study'], group_names: ['Kitchen','Study'], shuffle: true, repeat: 'off', item };
  const html = renderToStaticMarkup(<MusicNowPlaying room={room} queue={null} queueState="loading" favorites={[item]} pending={false} rooms={() => {}} control={async () => {}} heart={() => {}} />);
  expect(html).toContain('Guardada'); expect(html).toContain('Quitar de favoritos Song'); expect(html).toContain('mu-toggles'); expect(html).toContain('SÍ'); expect(html).toContain('NO');
  expect(html).toContain('mu-now-volume'); expect(html).toContain('Kitchen + 1'); expect(html).toContain('mu-up-next');
  const idle = renderToStaticMarkup(<MusicMiniPlayer room={{ ...room, state: 'Idle', artist: '' }} pending={false} onOpen={() => {}} onRooms={() => {}} onControl={() => {}} />);
  expect(idle).not.toContain('Inactivo ·');
});

test('two room-slider settlers waiting behind the same command both send their final levels after separate cooldowns', async () => {
  let time = 1000, commandAt = 0, pending = false; let release!: () => void;
  const waits: { ms: number; resolve: () => void }[] = []; const sent: [string, number][] = [];
  const sender = createVolumeSender(() => ({ active: true, pending, commandAt }), async (room, value) => {
    pending = true; commandAt = time; sent.push([room, value]);
    await new Promise<void>(resolve => { release = resolve; }); pending = false;
  }, { now: () => time, wait: ms => new Promise<void>(resolve => waits.push({ ms, resolve: () => { time += ms; resolve(); } })) });
  let first!: () => void, second!: () => void;
  const a = createVolumeSettler(value => sender('Kitchen', value), { later: fn => { first = fn; return 1; }, cancel: () => {} });
  const b = createVolumeSettler(value => sender('Study', value), { later: fn => { second = fn; return 1; }, cancel: () => {} });
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  a.change(.1); a.change(.4); b.change(.6); b.change(.7); first(); second(); await flush();
  expect(waits[0]!.ms).toBe(600); waits[0]!.resolve(); await flush(); expect(sent).toEqual([['Kitchen', .4]]);
  release(); await flush(); expect(waits[1]!.ms).toBe(1600); waits[1]!.resolve(); await flush();
  expect(sent).toEqual([['Kitchen', .4], ['Study', .7]]); release(); await flush(); a.dispose(); b.dispose();
});

test('volume coalesces a drag into one settled command, serializes pending commands, and cleanup cancels unsent work', async () => {
  let callback: (() => void) | undefined; const sent: number[] = []; let release!: () => void;
  const settle = createVolumeSettler(async value => { sent.push(value); await new Promise<void>(resolve => { release = resolve; }); }, { later: fn => { callback = fn; return 1; }, cancel: () => { callback = undefined; } });
  for (const value of [.1, .3, .7, .5]) settle.change(value);
  expect(sent).toEqual([]); callback!(); expect(sent).toEqual([.5]);
  settle.change(.8); callback!(); expect(sent).toEqual([.5]);
  release(); await new Promise(resolve => setTimeout(resolve, 0)); callback!(); expect(sent).toEqual([.5, .8]);
  release(); settle.change(.2); settle.dispose(); expect(callback).toBeUndefined();
});
