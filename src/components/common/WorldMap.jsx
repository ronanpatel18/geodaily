import { useEffect, useRef, useState } from 'react';
import { LngLatBounds, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useApp } from '../../context/AppContext';

// MapLibre v6 looks for its worker next to its own module URL, which doesn't exist once
// Vite bundles it. Point it at the emitted worker file instead.
setWorkerUrl(workerUrl);

// Free vector style (no API key). Swap for MapTiler/Protomaps later if needed.
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const LINES_SRC = 'geodaily-lines';

const markerClass = (m) =>
  `marker marker--${m.kind} ${m.active ? 'is-active' : ''} ${m.dim ? 'is-dim' : ''} ${m.onClick ? 'is-clickable' : ''}`;

// Handlers read btn._m so props can change without rebuilding the DOM node
// (rebuilding under the cursor would make hover highlighting flicker).
function buildMarkerEl(m) {
  const root = document.createElement('div');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn._m = m;
  btn.appendChild(Object.assign(document.createElement('span'), { className: 'marker__dot' }));
  btn.appendChild(Object.assign(document.createElement('span'), { className: 'marker__label' }));
  btn.addEventListener('click', (e) => { e.stopPropagation(); btn._m.onClick?.(); });
  btn.addEventListener('mouseenter', () => btn._m.onHover?.(true));
  btn.addEventListener('mouseleave', () => btn._m.onHover?.(false));
  root.appendChild(btn);
  return { root, btn };
}

// Pin "drop" when a marker appears or moves. WAAPI (not a CSS class) so it can replay on the
// same node; skipped for reduced-motion users.
function dropIn(dot) {
  if (!dot.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  dot.animate(
    [
      { transform: 'translateY(-18px) scale(.6)', opacity: 0 },
      { transform: 'translateY(2px) scale(1.1)', opacity: 1, offset: 0.7 },
      { transform: 'translateY(0) scale(1)', opacity: 1 },
    ],
    { duration: 380, easing: 'cubic-bezier(.22,1,.36,1)' },
  );
}

function updateMarkerEl(btn, m) {
  btn._m = m;
  btn.className = markerClass(m);
  btn.tabIndex = m.onClick ? 0 : -1;
  btn.children[0].textContent = m.num ?? '';
  btn.children[1].textContent = m.label ?? '';
  btn.children[1].style.display = m.label ? '' : 'none';
}

// Theme the existing vector map without changing geographic data. Safe to rerun on a live map.
function applyMapTheme(map, labels) {
  const tokens = getComputedStyle(document.documentElement);
  const mapColor = (name) => tokens.getPropertyValue(name).trim();
  for (const layer of map.getStyle().layers || []) {
    const id = layer.id.toLowerCase();
    if (layer.id === LINES_SRC) map.setPaintProperty(layer.id, 'line-color', mapColor('--accent'));
    else if (layer.type === 'background') map.setPaintProperty(layer.id, 'background-color', mapColor('--map-bg'));
    else if (layer.type === 'fill' && !id.includes('building')) {
      map.setPaintProperty(layer.id, 'fill-color', id.includes('water') ? mapColor('--map-water') : id.includes('park') || id.includes('landcover') ? mapColor('--map-park') : mapColor('--map-land'));
    } else if (layer.type === 'line') map.setPaintProperty(layer.id, 'line-color', id.includes('boundary') ? mapColor('--map-boundary') : mapColor('--map-road'));
    else if (layer.type === 'symbol' && !labels) map.setLayoutProperty(layer.id, 'visibility', 'none');
    else if (layer.type === 'symbol' && layer.layout?.['text-field']) {
      map.setPaintProperty(layer.id, 'text-color', mapColor('--map-text'));
      map.setPaintProperty(layer.id, 'text-halo-color', mapColor('--map-halo'));
    }
  }
}

/**
 * Interactive 3D globe (MapLibre GL, globe projection).
 *   markers: { id, lat, lng, kind: 'pin'|'guess'|'actual', label?, num?, active?, dim?, onClick?, onHover? }
 *   lines:   { from: {lat,lng}, to: {lat,lng}, active? }  (dashed segments)
 *   onPick:  ({lat, lng}) => void — called when the globe is clicked
 *   fit:     true to frame all markers (padding applied) whenever the marker set changes
 *   interactive: false renders a static, non-interactive globe (used for the home preview)
 *   spin:    degrees of longitude per second to auto-rotate (0 = off; ignored for reduced motion)
 *   labels / attribution: false hides place labels / the built-in attribution control
 */
const zoomForHeight = (h) => Math.max(0, Math.log2((0.9 * (h || 300)) / 163));

export default function WorldMap({
  markers = [], lines = [], onPick, fit = false, interactive = true, controls = true,
  spin = 0, labels = true, attribution = true, className = '', children,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerObjs = useRef(new Map());
  const onPickRef = useRef(onPick);
  const [ready, setReady] = useState(false);
  onPickRef.current = onPick;
  const { theme } = useApp();

  // Create / destroy the map once.
  useEffect(() => {
    // Globe diameter ≈ 163 * 2^zoom px; frame it at ~90% of the container height.
    const map = new MapLibreMap({
      container: containerRef.current,
      style: STYLE_URL,
      center: [10, 20],
      zoom: zoomForHeight(containerRef.current.clientHeight),
      minZoom: 0,
      maxZoom: 12,
      interactive,
      dragRotate: false,
      pitchWithRotate: false,
      attributionControl: attribution ? { compact: true } : false,
    });
    mapRef.current = map;
    if (interactive) {
      map.touchZoomRotate.disableRotation();
      if (controls) map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
      map.on('click', (e) => {
        const { lat, lng } = e.lngLat.wrap();
        onPickRef.current?.({ lat, lng });
      });
    }
    map.on('style.load', () => {
      map.setProjection({ type: 'globe' });
      map.addSource(LINES_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: LINES_SRC,
        type: 'line',
        source: LINES_SRC,
        paint: {
          'line-width': 2,
          'line-dasharray': [2, 2],
          'line-opacity': ['case', ['==', ['get', 'active'], false], 0.2, 1],
        },
      });
      applyMapTheme(map, labels);
      setReady(true);
    });
    return () => {
      setReady(false);
      markerObjs.current = new Map();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive]);

  // Static previews: keep the whole globe framed when the container resizes.
  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (interactive || !map || !el) return;
    const ro = new ResizeObserver(() => { map.resize(); map.setZoom(zoomForHeight(el.clientHeight)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [interactive]);

  // Auto-rotate (eastward drift) for decorative globes.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !spin) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(now - last, 100) / 1000; // clamp so a background tab doesn't jump
      last = now;
      const c = map.getCenter();
      map.setCenter([((c.lng - spin * dt + 540) % 360) - 180, c.lat]);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ready, spin]);

  // Recolor in place when the theme changes, keeping the view and any pin.
  useEffect(() => {
    if (ready && mapRef.current) applyMapTheme(mapRef.current, labels);
  }, [theme, ready, labels]);

  // Sync dashed lines.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.getSource(LINES_SRC)?.setData({
      type: 'FeatureCollection',
      features: lines.map((l) => ({
        type: 'Feature',
        properties: { active: l.active !== false },
        geometry: { type: 'LineString', coordinates: [[l.from.lng, l.from.lat], [l.to.lng, l.to.lat]] },
      })),
    });
  }, [ready, lines]);

  // Sync markers in place, keyed by id.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const live = markerObjs.current;
    const ids = new Set(markers.map((m) => m.id));
    live.forEach((entry, id) => { if (!ids.has(id)) { entry.marker.remove(); live.delete(id); } });
    markers.forEach((m) => {
      let entry = live.get(m.id);
      const isNew = !entry;
      if (isNew) {
        const { root, btn } = buildMarkerEl(m);
        entry = { btn, marker: new Marker({ element: root, anchor: 'center' }).setLngLat([m.lng, m.lat]).addTo(map) };
        live.set(m.id, entry);
      }
      const prev = entry.marker.getLngLat();
      const moved = prev.lng !== m.lng || prev.lat !== m.lat;
      entry.marker.setLngLat([m.lng, m.lat]);
      updateMarkerEl(entry.btn, m);
      if (isNew || moved) dropIn(entry.btn.children[0]);
    });
  }, [markers]);

  const fitKey = fit ? markers.map((m) => `${m.id}:${m.lat.toFixed(2)},${m.lng.toFixed(2)}`).join('|') : '';
  useEffect(() => {
    const map = mapRef.current;
    if (!fit || !ready || !map || markers.length === 0) return;
    const b = new LngLatBounds();
    markers.forEach((m) => b.extend([m.lng, m.lat]));
    map.resize();
    map.fitBounds(b, { padding: 70, maxZoom: 5, duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, ready]);

  return (
    <div className={`worldmap ${onPick ? 'worldmap--pickable' : ''} ${className}`}>
      <div ref={containerRef} className="worldmap__canvas" />
      {children}
    </div>
  );
}
