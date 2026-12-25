import { Bounds, TileLayer, type Coords, type DoneCallback, type LatLng, type Map as LeafletMap } from 'leaflet';
import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import { canPrefetch, widerUrl } from '../lib/tiles';

// Wider and wider maps, kept underneath the main one. Zooming out shows places whose images haven't been
// asked for yet, which would be blank: with these, they're blurry for a moment instead. Each is a handful
// of images, enlarged, and covers what zooming out two or three steps from the one before it shows.

const ZOOMS = [14, 11, 8, 5, 2];
/** Any more enlarged than this and it's under a closer one, so drawing it would be wasted. */
const MOST_ENLARGED = 5;

/** What Leaflet calls to decide which images to load, and doesn't have in its types. */
interface TiledLayer {
  _map: LeafletMap;
  _getTiledPixelBounds: (centre: LatLng) => Bounds;
}

const WideLayer = TileLayer.extend({
  /** As much as the screen shows one step closer than these images are made for, wherever it is now. */
  _getTiledPixelBounds(this: TiledLayer & { options: { maxNativeZoom: number } }, centre: LatLng) {
    const middle = this._map.project(centre, this.options.maxNativeZoom).floor();
    const half = this._map.getSize().divideBy(4);
    return new Bounds(middle.subtract(half), middle.add(half));
  },
  /** The main map's images go first. */
  createTile(this: TileLayer, coords: Coords, done: DoneCallback) {
    const image = (TileLayer.prototype as unknown as { createTile: (c: Coords, d: DoneCallback) => HTMLImageElement }).createTile.call(this, coords, done);
    image.fetchPriority = 'low';
    return image;
  },
}) as unknown as typeof TileLayer;

export function WiderMap() {
  const map = useMap();

  useEffect(() => {
    const url = widerUrl();
    if (!url || !canPrefetch()) return;
    const layers = ZOOMS.map((zoom) =>
      new WideLayer(url, {
        className: 'recolour-in-dark',
        minNativeZoom: zoom,
        maxNativeZoom: zoom,
        minZoom: zoom + 1,
        maxZoom: map.getMaxZoom(),
        // The closest on top, and all of them under the main map.
        zIndex: zoom - 20,
        updateWhenIdle: true,
        updateWhenZooming: false,
      }).addTo(map),
    );
    const showNeeded = () =>
      layers.forEach((layer, i) => {
        const container = layer.getContainer();
        if (container) container.style.display = map.getZoom() - ZOOMS[i] > MOST_ENLARGED ? 'none' : '';
      });
    showNeeded();
    map.on('zoom zoomanim', showNeeded);
    return () => {
      map.off('zoom zoomanim', showNeeded);
      layers.forEach((layer) => layer.remove());
    };
  }, [map]);

  return null;
}
