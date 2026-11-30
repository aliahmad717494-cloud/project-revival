// @ts-nocheck
/**
 * Live navigation map (Master Upgrade, Phase 5 — Worker D).
 *
 * Dependency-free OpenStreetMap slippy map: 3×3 tiles around the live
 * position, a position marker, and the route as an SVG polyline.
 * Tiles are keyless OSM tiles with the required attribution — no map
 * library, no key, no account. Nothing is shown until a REAL GPS fix
 * exists: with no position the map renders an honest empty state, never
 * a guessed location. No animation runs while navigating (no panning
 * transitions, no pulsing marker) — the safety rule in the task.
 *
 * GeoJSON route coordinates are [lon, lat] pairs, as the routing
 * contract returns them.
 */
import { useRef } from 'react';

export const NAVIGATION_MAP_ZOOM = 15;
export const NAVIGATION_TILE_SIZE = 256;

export interface MapPosition {
  latitude: number;
  longitude: number;
}

export interface NavigationMapProps {
  position: MapPosition | null;
  destination?: { lat: number; lon: number } | null;
  routeGeometry?: Array<[number, number]> | null;
  tracking?: boolean;
  /** Map tap/click picks a destination (lat/lon from the tap point). */
  onSelectDestination?: (coords: { lat: number; lon: number }) => void;
}

/** Slippy-map tile x/y for a lat/lon at a zoom (standard OSM math). */
export function tileXYFor(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x, y };
}

/** World pixel coordinates (256 px per tile) for a lat/lon at a zoom. */
export function worldPixelsFor(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n * NAVIGATION_TILE_SIZE;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n * NAVIGATION_TILE_SIZE;
  return { x, y };
}

/** Inverse of worldPixelsFor: pixel → lat/lon. */
export function latLonForWorldPixels(x: number, y: number, zoom: number): { lat: number; lon: number } {
  const n = 2 ** zoom;
  const lon = (x / (n * NAVIGATION_TILE_SIZE)) * 360 - 180;
  const mercN = Math.PI * (1 - (2 * y) / (n * NAVIGATION_TILE_SIZE));
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(mercN));
  return { lat, lon };
}

function tileUrl(z: number, x: number, y: number): string {
  const n = 2 ** z;
  const wrappedX = ((x % n) + n) % n;
  const clampedY = Math.max(0, Math.min(n - 1, y));
  return `https://tile.openstreetmap.org/${z}/${wrappedX}/${clampedY}.png`;
}

export function NavigationMap({ position, destination, routeGeometry, tracking, onSelectDestination }: NavigationMapProps) {
  const planeRef = useRef<HTMLDivElement>(null);

  if (!position) {
    return (
      <div data-testid="navigation-map-empty" aria-label="Navigation map — no location yet">
        <p>Map appears once your live location is available.</p>
        <p>No location is shown until you allow location access — nothing here is guessed.</p>
      </div>
    );
  }

  const zoom = NAVIGATION_MAP_ZOOM;
  const centerTile = tileXYFor(position.latitude, position.longitude, zoom);
  const centerWorld = worldPixelsFor(position.latitude, position.longitude, zoom);
  const originX = (centerTile.x - 1) * NAVIGATION_TILE_SIZE;
  const originY = (centerTile.y - 1) * NAVIGATION_TILE_SIZE;
  const planeX = centerWorld.x - originX;
  const planeY = centerWorld.y - originY;

  const tiles: Array<{ key: string; url: string; left: number; top: number }> = [];
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      tiles.push({
        key: `${centerTile.x + dx}/${centerTile.y + dy}`,
        url: tileUrl(zoom, centerTile.x + dx, centerTile.y + dy),
        left: (dx + 1) * NAVIGATION_TILE_SIZE,
        top: (dy + 1) * NAVIGATION_TILE_SIZE,
      });
    }
  }

  const toPlane = (lat: number, lon: number): { x: number; y: number } => {
    const w = worldPixelsFor(lat, lon, zoom);
    return { x: w.x - originX, y: w.y - originY };
  };
  const destPlane = destination ? toPlane(destination.lat, destination.lon) : null;
  const routePoints = (routeGeometry ?? [])
    .map(([lon, lat]) => toPlane(lat, lon))
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' ');

  function handlePlaneClick(e: React.MouseEvent<HTMLDivElement>): void {
    if (!onSelectDestination) return;
    const plane = planeRef.current;
    if (!plane) return;
    const rect = plane.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    if (px < 0 || py < 0 || px > 768 || py > 768) return;
    const { lat, lon } = latLonForWorldPixels(originX + px, originY + py, zoom);
    onSelectDestination({ lat, lon });
  }

  return (
    <div data-testid="navigation-map" aria-label="Live navigation map" style={{ position: 'relative', width: '100%', height: 320, overflow: 'hidden' }}>
      <div
        ref={planeRef}
        data-testid="navigation-map-plane"
        onClick={handlePlaneClick}
        style={{
          position: 'absolute',
          width: 768,
          height: 768,
          left: `calc(50% - ${planeX.toFixed(1)}px)`,
          top: `calc(50% - ${planeY.toFixed(1)}px)`,
        }}
      >
        {tiles.map((t) => (
          <img key={t.key} src={t.url} alt="" draggable={false}
            style={{ position: 'absolute', left: t.left, top: t.top, width: 256, height: 256 }} />
        ))}
        {routePoints && (
          <svg data-testid="navigation-map-route" width={768} height={768}
            style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
            <polyline points={routePoints} fill="none" stroke="#2563eb" strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />
          </svg>
        )}
        <div
          data-testid="navigation-map-marker"
          aria-label={tracking ? 'Your live position (tracking)' : 'Your live position'}
          style={{
            position: 'absolute', left: planeX, top: planeY, width: 18, height: 18,
            borderRadius: '50%', background: '#2563eb', border: '3px solid #ffffff',
            transform: 'translate(-50%, -50%)',
          }}
        />
        {destPlane && (
          <div
            data-testid="navigation-map-destination-marker"
            aria-label="Destination"
            style={{
              position: 'absolute', left: destPlane.x, top: destPlane.y, width: 18, height: 18,
              borderRadius: '50%', background: '#dc2626', border: '3px solid #ffffff',
              transform: 'translate(-50%, -50%)',
            }}
          />
        )}
      </div>
      <div data-testid="navigation-map-attribution" style={{ position: 'absolute', right: 4, bottom: 4, fontSize: 11, background: 'rgba(255,255,255,0.85)', padding: '2px 6px' }}>
        © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors
      </div>
    </div>
  );
}

export default NavigationMap;
