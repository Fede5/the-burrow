import { useEffect, useState } from 'react';
import type { MapDevice } from '../../api.ts';
import './wall-cameras.css';

/** How often each tile asks for a fresh still. Stills, not streams: a grid of live MJPEG would load the tablet. */
export const CAMERA_STILL_MS = 3_000;

/** The panel's still and live routes, wall networks only (the server's panelDevice rule). */
export const cameraStill = (entityId: string, tick: number) =>
  `/api/panel/m/map/snapshot/${encodeURIComponent(entityId)}?t=${tick}`;
export const cameraLive = (entityId: string) =>
  `/api/panel/m/map/stream/${encodeURIComponent(entityId)}`;

/** The cameras the wall may show: the Map's visible camera marks, by name. */
export function wallCameras(devices: readonly MapDevice[]): MapDevice[] {
  return devices
    .filter((device) => device.kind === 'camera')
    .sort((a, b) => a.display_name.localeCompare(b.display_name, 'es'));
}

/**
 * LA CASA · Cámaras (es-ar fork): every camera on the Map as a grid of stills
 * that refresh every few seconds; a tap opens that one live, full size.
 */
export function WallCameras({ devices }: { devices: readonly MapDevice[] }) {
  const cams = wallCameras(devices);
  const [tick, setTick] = useState(() => Date.now());
  const [open, setOpen] = useState<MapDevice | null>(null);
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
        <img src={cameraLive(open.entity_id)} alt={`${open.display_name} en vivo`} />
        <div className="wall-cam-live-bar">
          <b>{open.display_name}</b>
          <button type="button" className="wall-cam-back" onClick={() => setOpen(null)}>Volver a las cámaras</button>
        </div>
      </section>
    );
  }
  return (
    <div className="wall-cams" data-count={cams.length}>
      {cams.map((cam) => (
        <button key={cam.entity_id} type="button" className="wall-cam" data-wall-camera={cam.entity_id} onClick={() => setOpen(cam)}>
          <img src={cameraStill(cam.entity_id, tick)} alt={cam.display_name} loading="lazy" />
          <span>{cam.display_name}</span>
        </button>
      ))}
    </div>
  );
}
