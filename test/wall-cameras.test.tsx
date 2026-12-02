import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MapDevice } from '../client/src/api.ts';
import { WallCameras, cameraLive, cameraName, cameraStill, wallCameras } from '../client/src/wall/cameras/WallCameras.tsx';

const dev = (entity_id: string, kind: MapDevice['kind'], display_name: string): MapDevice => ({
  entity_id, kind, display_name, room: 'garage', floor: 1, x: 1, y: 1, hero: 0, room_x: null, room_y: null, state: 'idle',
});

describe('wall cameras (es-ar fork)', () => {
  test('only cameras, sorted by name', () => {
    const got = wallCameras([dev('light.a', 'light', 'Luz'), dev('camera.z', 'camera', 'Patio'), dev('camera.a', 'camera', 'Cochera')]);
    expect(got.map((d) => d.entity_id)).toEqual(['camera.a', 'camera.z']);
  });
  test('panel routes are encoded', () => {
    expect(cameraStill('camera.front door', 5)).toBe('/api/panel/m/map/snapshot/camera.front%20door?t=5');
    expect(cameraLive('camera.x', 7)).toBe('/api/panel/m/map/stream/camera.x?try=7');
  });
  test('grid of stills, one tile per camera; empty says so', () => {
    const html = renderToStaticMarkup(createElement(WallCameras, { devices: [dev('camera.a', 'camera', 'Cochera'), dev('camera.b', 'camera', 'Frente')] }));
    expect(html).toContain('data-count="2"');
    expect(html).toContain('data-wall-camera="camera.a"');
    expect(html).toContain('/api/panel/m/map/snapshot/camera.b?t=');
    expect(renderToStaticMarkup(createElement(WallCameras, { devices: [] }))).toContain('Todavía no hay cámaras en el mapa.');
  });
});

describe('wall cameras, names and twins', () => {
  test('drops the stream quality from the name', () => {
    expect(cameraName('Backyard HD Stream')).toBe('Backyard');
    expect(cameraName('Garage SD stream')).toBe('Garage');
    expect(cameraName('Patio')).toBe('Patio');
  });
  test('an SD twin of an HD camera is left out, a lone SD stays', () => {
    const got = wallCameras([
      dev('camera.backyard_hd_stream', 'camera', 'Backyard HD Stream'),
      dev('camera.backyard_sd_stream', 'camera', 'Backyard SD Stream'),
      dev('camera.door_sd_stream', 'camera', 'Door SD Stream'),
    ]).map((cam) => cam.entity_id);
    expect(got).toEqual(['camera.backyard_hd_stream', 'camera.door_sd_stream']);
  });
});
