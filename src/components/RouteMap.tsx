import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { CabRoute, EmployeeFull, Office } from '../lib/types.ts';

interface RouteMapProps {
  office?: Office;
  routes?: CabRoute[];
  employees?: EmployeeFull[];
  selectedRouteId?: string | null;
  onSelectRoute?: (routeId: string) => void;
  heightClass?: string;
  pickMode?: boolean;
  pickedCoords?: { lat: number; lng: number } | null;
  onPickLocation?: (coords: { lat: number; lng: number }) => void;
}

export const RouteMap: React.FC<RouteMapProps> = ({
  office,
  routes = [],
  employees = [],
  selectedRouteId = null,
  onSelectRoute,
  heightClass = 'h-[480px]',
  pickMode = false,
  pickedCoords = null,
  onPickLocation,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onPickRef = useRef(onPickLocation);
  onPickRef.current = onPickLocation;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const center: [number, number] = office
      ? [office.lat, office.lng]
      : pickedCoords
      ? [pickedCoords.lat, pickedCoords.lng]
      : [30.7082, 76.7389];

    const map = L.map(containerRef.current, {
      center,
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (onPickRef.current) {
        onPickRef.current({
          lat: Number(e.latlng.lat.toFixed(6)),
          lng: Number(e.latlng.lng.toFixed(6)),
        });
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds: L.LatLngExpression[] = [];

    if (office) {
      bounds.push([office.lat, office.lng]);
      const officeIcon = L.divIcon({
        className: 'smartcab-marker-icon',
        html: `<div style="background:#17243A;color:#F59E0B;border:2px solid #F59E0B;width:30px;height:30px;border-radius:6px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:11px;box-shadow:0 2px 8px rgba(0,0,0,0.3);">HQ</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      L.marker([office.lat, office.lng], { icon: officeIcon })
        .bindPopup(
          `<div style="font-size:12px;"><strong>${office.name}</strong><br/>${office.address}<br/><span style="color:#64748B;">${office.lat.toFixed(4)}, ${office.lng.toFixed(4)}</span></div>`
        )
        .addTo(group);
    }

    if (routes.length > 0) {
      for (const route of routes) {
        const isSelected = !selectedRouteId || selectedRouteId === route.id;
        const opacity = isSelected ? 0.92 : 0.22;
        const weight = selectedRouteId === route.id ? 5 : 3.5;

        if (route.geometry && route.geometry.length >= 2) {
          const line = L.polyline(route.geometry, {
            color: route.color,
            weight,
            opacity,
            dashArray: route.geometrySource === 'straight_fallback' ? '6 6' : undefined,
          });
          line.on('click', () => onSelectRoute?.(route.id));
          line.bindPopup(
            `<div style="font-size:12px;"><strong>${route.routeLabel} · ${route.vehicleNumber}</strong><br/>Driver: ${route.driverName}<br/>Distance: ${route.totalDistanceKm} km · ${route.totalDurationMin} min<br/>Stops: ${route.stops.length}/${route.capacity} (${route.utilizationPercent}%)</div>`
          );
          line.addTo(group);
        }

        for (let sIdx = 0; sIdx < route.stops.length; sIdx++) {
          const stop = route.stops[sIdx];
          if (typeof stop.lat !== 'number' || typeof stop.lng !== 'number' || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lng)) {
            continue;
          }
          bounds.push([stop.lat, stop.lng]);
          const isDrop = route.tripType === 'drop';
          const isLast = isDrop && (stop.isLastDrop || sIdx === route.stops.length - 1);
          const dp =
            stop.dropPriority ||
            (stop.gender === 'female' ? 'female_first' : stop.gender === 'male' ? 'male_last' : 'unspecified');
          const borderColor = isDrop
            ? dp === 'female_first'
              ? '#BE185D'
              : dp === 'male_last'
              ? '#17243A'
              : '#B45309'
            : '#FFFFFF';
          const bgFill = isDrop
            ? dp === 'female_first'
              ? '#9D174D'
              : dp === 'male_last'
              ? '#17243A'
              : '#D97706'
            : route.color;
          const size = selectedRouteId === route.id ? 26 : 22;
          const lastBadge = isLast
            ? `<span style="position:absolute;top:-11px;left:50%;transform:translateX(-50%);background:#17243A;color:#F4BC36;border:1px solid #F4BC36;font-size:8px;font-weight:800;padding:0 4px;border-radius:3px;white-space:nowrap;">LAST</span>`
            : '';
          const stopIcon = L.divIcon({
            className: 'smartcab-marker-icon',
            html: `<div style="position:relative;background:${bgFill};color:#fff;border:2px solid ${borderColor};width:${size}px;height:${size}px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:11px;opacity:${opacity};box-shadow:0 1px 5px rgba(0,0,0,0.3);">${lastBadge}${stop.sequence}</div>`,
            iconSize: [size, size],
            iconAnchor: [size / 2, size / 2],
          });
          const marker = L.marker([stop.lat, stop.lng], { icon: stopIcon });
          marker.on('click', () => onSelectRoute?.(route.id));
          const groupLabel = isDrop
            ? dp === 'female_first'
              ? 'Female Drop'
              : dp === 'male_last'
              ? isLast
                ? 'Male Drop · LAST DROP'
                : 'Male Drop'
              : 'Gender Review Needed'
            : 'Pickup';
          const escapeText = (val: string) =>
            String(val || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch));
          marker.bindPopup(
            `<div style="font-size:12px;line-height:1.45;"><strong>${escapeText(route.routeLabel)} Stop #${stop.sequence}</strong> · <span style="color:${borderColor === '#FFFFFF' ? '#475569' : borderColor};font-weight:600;">${groupLabel}</span><br/>${escapeText(stop.employeeName)} (${escapeText(stop.employeeCode)})<br/>${escapeText(stop.originalAddress || `${stop.locality}, ${stop.city}`)}<br/>ETA: <strong>${escapeText(stop.etaDate)} ${escapeText(stop.etaTime)}</strong></div>`
          );
          marker.addTo(group);
        }
      }
    } else if (employees.length > 0) {
      for (const emp of employees) {
        if (typeof emp.lat !== 'number' || typeof emp.lng !== 'number') continue;
        bounds.push([emp.lat, emp.lng]);
        const vStatus = emp.verificationStatus || (emp.geocodeStatus === 'verified' ? 'auto_verified' : emp.geocodeStatus === 'invalid' ? 'failed' : 'needs_review');
        const fillColor =
          vStatus === 'auto_verified'
            ? '#059669'
            : vStatus === 'locality_verified'
            ? '#0D9488'
            : vStatus === 'manually_verified'
            ? '#17243A'
            : vStatus === 'approximate'
            ? '#D97706'
            : vStatus === 'failed'
            ? '#DC2626'
            : '#EA580C';
        const statusText =
          vStatus === 'auto_verified'
            ? 'Exact Verified'
            : vStatus === 'locality_verified'
            ? 'Locality Verified'
            : vStatus === 'manually_verified'
            ? 'Manually Confirmed'
            : vStatus === 'approximate'
            ? 'Approximate'
            : vStatus === 'failed'
            ? 'Search Failed'
            : 'Needs Review';
        const dot = L.circleMarker([emp.lat, emp.lng], {
          radius: 6,
          fillColor,
          color: '#FFFFFF',
          weight: 1.5,
          fillOpacity: 0.92,
        });
        dot.bindPopup(
          `<div style="font-size:12px;"><strong>${emp.name}</strong> (${emp.employeeCode})<br/>${emp.locality || emp.city}, ${emp.city}<br/>Status: <strong>${statusText}</strong><br/><span style="color:#64748B;">${emp.lat.toFixed(5)}, ${emp.lng.toFixed(5)}</span></div>`
        );
        dot.addTo(group);
      }
    }

    if (pickedCoords) {
      bounds.push([pickedCoords.lat, pickedCoords.lng]);
      const pinIcon = L.divIcon({
        className: 'smartcab-marker-icon',
        html: `<div style="background:#D97706;color:#17243A;border:2px solid #17243A;width:26px;height:26px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;box-shadow:0 2px 8px rgba(0,0,0,0.35);cursor:${pickMode ? 'grab' : 'default'};">+</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      const pinMarker = L.marker([pickedCoords.lat, pickedCoords.lng], {
        icon: pinIcon,
        draggable: pickMode,
      }).addTo(group);
      if (pickMode) {
        pinMarker.on('dragend', () => {
          const pos = pinMarker.getLatLng();
          if (onPickRef.current) {
            onPickRef.current({
              lat: Number(pos.lat.toFixed(6)),
              lng: Number(pos.lng.toFixed(6)),
            });
          }
        });
      }
    }

    if (bounds.length >= 2) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 14 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 13);
    }
  }, [office, routes, employees, selectedRouteId, pickedCoords, pickMode, onSelectRoute]);

  return (
    <div className="relative w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
      <div
        ref={containerRef}
        className={`w-full ${heightClass} ${pickMode ? 'cursor-crosshair' : ''}`}
      />
      {pickMode && (
        <div className="pointer-events-none absolute top-3 left-3 z-[400] rounded-md bg-[#17243A] px-3 py-1.5 text-xs font-medium text-white shadow">
          Click map or drag the pin to set exact GPS coordinates
        </div>
      )}
    </div>
  );
};
