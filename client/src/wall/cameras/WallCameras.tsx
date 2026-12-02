import { useEffect, useState } from 'react';
import type { MapDevice } from '../../api.ts';
import './wall-cameras.css';

/**
 * How often each tile asks for a fresh still. Stills, not streams: a grid of
 * live MJPEG would load the tablet. Every still is an ffmpeg grab in Home
 * Assistant on a camera that serves only a few streams at once, so not often.
 */
export const CAMERA_STILL_MS = 10_000;

/** The panel's still and live routes, wall networks only (the server's panelDevice rule). */
export const cameraStill = (entityId: string, tick: number) =>
  `/api/panel/m/map/snapshot/${encodeURIComponent(entityId)}?t=${tick}`;
/**
 * A fresh URL per open (`try`): the WebView keeps an <img> by its URL, so
 * reopening a camera whose first stream ended early would show that empty
 * image again without asking the server.
 */
export const cameraLive = (entityId: string, attempt: string | number) =>
  `/api/panel/m/map/stream/${encodeURIComponent(entityId)}?try=${attempt}`;

/** How long the live view waits before asking again after its stream ends. */
export const CAMERA_RETRY_MS = 2_000;

/**
 * How long the live view waits for its first frame before asking again. A
 * stream the camera refused comes back as an empty 200, and the WebView fires
 * neither load nor error for an empty MJPEG, so only a clock notices.
 */
export const CAMERA_FIRST_FRAME_MS = 6_000;

/** "Backyard HD Stream" -> "Backyard": the stream quality is noise on the wall. */
export const cameraName = (name: string) => name.replace(/\s+(HD|SD)\s+Stream$/i, '').trim() || name;

/** The cameras the wall may show: the Map's visible camera marks, by name. */
/** An SD twin of a camera that also has its HD stream on the Map is left out. */
export function wallCameras(devices: readonly MapDevice[]): MapDevice[] {
  const cams = devices.filter((device) => device.kind === 'camera');
  const ids = new Set(cams.map((cam) => cam.entity_id));
  return cams
    .filter((cam) => !(/_sd_stream$/.test(cam.entity_id) && ids.has(cam.entity_id.replace(/_sd_stream$/, '_hd_stream'))))
    .sort((a, b) => cameraName(a.display_name).localeCompare(cameraName(b.display_name), 'es'));
}

/**
 * LA CASA · Cámaras (es-ar fork): every camera on the Map as a grid of stills
 * that refresh every few seconds; a tap opens that one live, full size.
 */
export function WallCameras({ devices }: { devices: readonly MapDevice[] }) {
  const cams = wallCameras(devices);
  const [tick, setTick] = useState(() => Date.now());
  const [open, setOpen] = useState<MapDevice | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Tiles whose last still failed (the camera was busy): a quiet line instead of a broken image.
  const [dark, setDark] = useState<Record<string, boolean>>({});
  const mark = (id: string, failed: boolean) => setDark((now) => (Boolean(now[id]) === failed ? now : { ...now, [id]: failed }));
  const [waiting, setWaiting] = useState(true);
  const show = (cam: MapDevice) => { setAttempt(Date.now()); setWaiting(true); setOpen(cam); };
  // The camera ended the stream or never started it (a Tapo serves only a few
  // streams at once): ask again shortly, under a fresh URL.
  const retry = () => {
    setWaiting(true);
    window.setTimeout(() => setAttempt(Date.now()), CAMERA_RETRY_MS);
  };
  useEffect(() => {
    if (!open || !waiting) return undefined;
    const timer = window.setTimeout(() => setAttempt(Date.now()), CAMERA_FIRST_FRAME_MS);
    return () => window.clearTimeout(timer);
  }, [open, waiting, attempt]);
  useEffect(() => {
    if (open) return undefined;
    const timer = setInterval(() => setTick(Date.now()), CAMERA_STILL_MS);
    return () => clearInterval(timer);
  }, [open]);

  if (cams.length === 0) {
    return <p className="wall-pane-empty" data-wall-cameras-empty="">Todavía no hay cámaras en el mapa.</p>;
  }
  if (open) {
    return (
      <section className="wall-cam-live" data-wall-camera-live={open.entity_id} aria-label={`${open.display_name} en vivo`}>
        <img
          key={attempt}
          src={cameraLive(open.entity_id, attempt)}
          alt={`${cameraName(open.display_name)} en vivo`}
          onLoad={() => setWaiting(false)}
          onError={retry}
        />
        {waiting ? <p className="wall-cam-wait" aria-live="polite">Conectando con la cámara…</p> : null}
        <div className="wall-cam-live-bar">
          <b>{cameraName(open.display_name)}</b>
          <button type="button" className="wall-cam-back" onClick={() => setOpen(null)}>Volver a las cámaras</button>
        </div>
      </section>
    );
  }
  return (
    <div className="wall-cams" data-count={cams.length}>
      {cams.map((cam) => (
        <button key={cam.entity_id} type="button" className="wall-cam" data-wall-camera={cam.entity_id} onClick={() => show(cam)}>
          <img
            src={cameraStill(cam.entity_id, tick)}
            alt={cameraName(cam.display_name)}
            loading="lazy"
            data-dark={dark[cam.entity_id] ? 'true' : undefined}
            onLoad={() => mark(cam.entity_id, false)}
            onError={() => mark(cam.entity_id, true)}
          />
          {dark[cam.entity_id] ? <i className="wall-cam-dark">Sin imagen por ahora</i> : null}
          <span>{cameraName(cam.display_name)}</span>
        </button>
      ))}
    </div>
  );
}
