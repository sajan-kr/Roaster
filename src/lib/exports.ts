import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { EmployeeFull, Roster, Vehicle } from './types.ts';
import { formatTime12Hour } from './i18n.ts';
import { resolveEmployeeVerificationStatus, VERIFICATION_STATUS_LABELS } from './locationStatus.ts';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportRowsToCsv(filename: string, rows: Record<string, string | number>[]) {
  if (!rows.length) return;
  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), filename);
}

export function exportRowsToExcel(filename: string, sheetName: string, rows: Record<string, string | number>[]) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Notice: 'No rows available' }]);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  triggerDownload(
    new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename
  );
}

export function exportTableToPdf(
  filename: string,
  title: string,
  subtitle: string,
  headers: string[],
  rows: (string | number)[][]
) {
  const doc = new jsPDF({ orientation: 'landscape' });
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text('SmartCab — ' + title, 14, 14);
  doc.setTextColor(71, 85, 105);
  doc.setFontSize(9);
  doc.text(subtitle, 14, 30);

  autoTable(doc, {
    startY: 35,
    head: [headers],
    body: rows,
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [11, 31, 58], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [244, 246, 249] },
  });

  doc.save(filename);
}

export function downloadSampleEmployeeTemplate() {
  const sampleRows = [
    {
      EmployeeID: 'EMP-101',
      EmployeeName: 'Ananya Sharma',
      Mobile: '+91 98765 43210',
      Email: 'ananya.sharma@company.com',
      Address: 'House 214, Sector 70, Mohali',
      City: 'Mohali',
      State: 'Punjab',
      PINCode: '160071',
      Latitude: '30.7016',
      Longitude: '76.7209',
      ServiceType: 'both',
    },
    {
      EmployeeID: 'EMP-102',
      EmployeeName: 'Rohan Gill',
      Mobile: '+91 98765 43211',
      Email: 'rohan.gill@company.com',
      Address: 'House 45, Sector 45, Chandigarh',
      City: 'Chandigarh',
      State: 'Chandigarh',
      PINCode: '160047',
      Latitude: '30.7069',
      Longitude: '76.7438',
      ServiceType: 'pickup',
    },
    {
      EmployeeID: 'EMP-103',
      EmployeeName: 'Simran Kaur',
      Mobile: '+91 98765 43212',
      Email: 'simran.kaur@company.com',
      Address: 'Tower C, VIP Road, Zirakpur',
      City: 'Zirakpur',
      State: 'Punjab',
      PINCode: '140603',
      Latitude: '',
      Longitude: '',
      ServiceType: 'both',
    },
  ];
  exportRowsToExcel('smartcab_employee_template.xlsx', 'Employees', sampleRows);
}

export function getRouteModeLabel(mode?: string): string {
  if (mode === 'gps') return 'GPS-based route';
  if (mode === 'address_provisional') return 'Address-based provisional route';
  if (mode === 'hybrid') return 'Hybrid (GPS + Address-based)';
  if (mode === 'manual') return 'Manually adjusted route';
  return 'Address-based provisional route';
}

export function getSequenceMethodLabel(method?: string): string {
  if (method === 'osrm_female_first_tsp') return 'OSRM Exact TSP (Female-First, Male-Last)';
  if (method === 'osrm_exact_tsp') return 'OSRM Exact Asymmetric TSP';
  if (method === 'locality_pickup') return 'Address-based Pickup (Inward)';
  if (method === 'locality_drop_female_first') return 'Address-based Drop (Female-First, Male-Last)';
  if (method === 'locality_drop') return 'Address-based Drop (Independent Outward)';
  if (method === 'manual') return 'Manual Admin Order';
  return 'Address-based Provisional';
}

export function getDropGroupLabel(dropPriority?: string, gender?: string): string {
  if (dropPriority === 'female_first' || gender === 'female') return 'FEMALE DROP';
  if (dropPriority === 'male_last' || gender === 'male') return 'MALE DROP';
  return 'REVIEW NEEDED';
}

export function getCabSeatBadge(capacity?: number): string {
  if (!capacity) return 'Pending';
  return capacity <= 4 ? '4-Seater' : capacity <= 6 ? '6-Seater' : `${capacity}-Seater`;
}

export function buildRosterExportRows(roster: Roster) {
  const rows: Record<string, string | number>[] = [];
  for (const r of roster.routes) {
    const isProv = r.routingMode === 'address_provisional' || r.geometrySource === 'address_estimate';
    const sortedStops = [...r.stops].sort((a, b) => a.sequence - b.sequence);
    const startingPoint =
      roster.tripType === 'drop'
        ? r.officeName
        : sortedStops[0]?.originalAddress || sortedStops[0]?.locality || 'Stop 1';
    const finalDestination =
      roster.tripType === 'pickup'
        ? r.officeName
        : sortedStops[sortedStops.length - 1]?.originalAddress || sortedStops[sortedStops.length - 1]?.locality || 'Last Stop';
    const cabType = getCabSeatBadge(r.capacity);
    for (const s of sortedStops) {
      const stopIsEstimate = s.locationSource === 'address_estimate' || s.lat === null || s.lat === undefined;
      rows.push({
        RosterNumber: roster.rosterNumber || `v${roster.versionNumber || 1}`,
        RosterVersion: `v${roster.versionNumber || 1}`,
        RosterDate: roster.rosterDate,
        RosterStatus: roster.status,
        Shift: roster.shiftName,
        TripType: roster.tripType,
        RouteStatus: getRouteModeLabel(r.routingMode),
        SequenceMethod: getSequenceMethodLabel(r.sequenceMethod),
        CabLabel: r.routeName || r.routeLabel,
        CabType: cabType,
        Vehicle: r.vehicleNumber || 'Pending Assignment',
        VehicleType: r.vehicleType || r.recommendedCabType || cabType,
        Capacity: `${sortedStops.length}/${r.capacity}`,
        StartingPoint: startingPoint,
        FinalDestination: finalDestination,
        Driver: r.driverName || 'Pending Assignment',
        DriverPhone: r.driverPhone || '',
        StopSeq: s.sequence,
        EmployeeCode: s.employeeCode,
        EmployeeName: s.employeeName,
        Gender: s.gender ? s.gender.charAt(0).toUpperCase() + s.gender.slice(1) : 'Unspecified',
        DropPriority: s.dropPriority || 'unspecified',
        DropGroup: roster.tripType === 'drop' ? getDropGroupLabel(s.dropPriority, s.gender) : 'PICKUP',
        LastDrop: roster.tripType === 'drop' && (s.isLastDrop || s.sequence === sortedStops[sortedStops.length - 1]?.sequence) ? 'LAST DROP' : '',
        EmployeePhone: s.phone || s.mobileMasked || '',
        OriginalAddress: s.originalAddress || `${s.locality}, ${s.city}`,
        Locality: s.locality,
        City: s.city,
        LocationBasis: stopIsEstimate ? 'Address-based estimate' : 'Exact GPS',
        ETADate: s.etaDate,
        ETATime: stopIsEstimate ? 'Window Estimate' : `${formatTime12Hour(s.etaTime)} (${s.etaTime})`,
        HomeToOfficeKm: stopIsEstimate ? 'Address-based estimate' : (s.directDistanceKm ?? ''),
        DirectMin: stopIsEstimate ? 'Estimate' : s.directDurationMin,
        RideMin: isProv ? 'Estimate' : s.cumulativeRideMin,
        ExtraDetourKm: s.extraDetourKm ?? '',
        ExtraDetourMin: s.extraDetourMin ?? '',
        DetourRatio: isProv ? '' : s.detourRatio,
        Status: s.pickupStatus,
        OfficeArrival: `${r.officeArrivalDate} ${formatTime12Hour(r.officeArrivalTime)}`,
      });
    }
  }
  return rows;
}

export function buildVehicleUtilizationRows(rosters: Roster[], vehicles: Vehicle[]) {
  return vehicles.map((v) => {
    const matched = rosters.flatMap((r) => r.routes).filter((rt) => rt.vehicleId === v.id);
    const totalKm = matched.reduce((s, rt) => s + rt.totalDistanceKm, 0);
    const avgUtil = matched.length
      ? Math.round(matched.reduce((s, rt) => s + rt.utilizationPercent, 0) / matched.length)
      : 0;
    return {
      VehicleNumber: v.vehicleNumber,
      VehicleType: v.vehicleType,
      Capacity: v.capacity,
      Status: v.status,
      Available: v.available ? 'Yes' : 'No',
      AssignedTrips: matched.length,
      TotalRoadKm: Number(totalKm.toFixed(2)),
      AvgUtilizationPct: avgUtil,
    };
  });
}

export function buildAllocationReportRows(roster: Roster, employees: EmployeeFull[]) {
  const stopMap = new Map<
    string,
    {
      routeName: string;
      routeMode: string;
      seq: number;
      originalAddress: string;
      phone: string;
      isEst: boolean;
      directKm?: number;
      directMin: number;
      detourKm?: number;
      detourMin?: number;
      eta: string;
    }
  >();
  for (const rt of roster.routes) {
    for (const s of rt.stops) {
      const isEst = s.locationSource === 'address_estimate' || s.lat === null || s.lat === undefined;
      stopMap.set(s.employeeId, {
        routeName: rt.routeName || rt.routeLabel,
        routeMode: getRouteModeLabel(rt.routingMode),
        seq: s.sequence,
        originalAddress: s.originalAddress || `${s.locality}, ${s.city}`,
        phone: s.phone || s.mobileMasked || '',
        isEst,
        directKm: s.directDistanceKm,
        directMin: s.directDurationMin,
        detourKm: s.extraDetourKm,
        detourMin: s.extraDetourMin,
        eta: isEst ? `${formatTime12Hour(s.etaTime)} (est.)` : `${s.etaDate} ${formatTime12Hour(s.etaTime)}`,
      });
    }
  }
  const unassignedMap = new Map(roster.unassigned.map((u) => [u.employeeId, u.reasonMessage]));

  return employees
    .filter((e) => e.status === 'active')
    .map((e) => {
      const assigned = stopMap.get(e.id);
      const unassignedReason = unassignedMap.get(e.id);
      const isEst = assigned ? assigned.isEst : true;
      const homeDist = assigned?.isEst ? 'Address-based estimate' : (assigned?.directKm ?? e.officeDistanceKm ?? 'Address-based estimate');
      const directTime = assigned?.isEst ? 'Estimate' : (assigned?.directMin || e.officeDurationMin || 'Estimate');
      return {
        RosterNumber: roster.rosterNumber || `v${roster.versionNumber || 1}`,
        EmployeeName: e.name,
        EmployeeCode: e.employeeCode.startsWith('AUTO-') ? 'Not Assigned' : e.employeeCode,
        Phone: assigned?.phone || e.address?.mobile || '',
        OriginalAddress: assigned?.originalAddress || `${e.address?.addressLine || e.locality || ''}${e.city ? `, ${e.city}` : ''}`.replace(/^,\s*/, ''),
        HomeToOfficeRoadKm: homeDist,
        DirectTravelMin: directTime,
        AssignedRoute: assigned?.routeName || 'Unassigned',
        RouteMode: assigned?.routeMode || '-',
        PickupOrder: assigned ? assigned.seq : '-',
        ExtraDetourKm: isEst ? '-' : (assigned?.detourKm ?? '-'),
        ExtraDetourMin: isEst ? '-' : (assigned?.detourMin ?? '-'),
        ETA: assigned?.eta || '-',
        Status: assigned ? 'Assigned to Route' : (unassignedReason || 'Not Included in Roster'),
      };
    });
}

export function buildEmployeeReportRows(employees: EmployeeFull[], rosters: Roster[]) {
  const stopMap = new Map<
    string,
    {
      rosterNumber: string;
      cab: string;
      routeMode: string;
      eta: string;
      vehicle: string;
      driver: string;
      isEst: boolean;
      directKm?: number;
      directMin?: number;
      detourKm?: number;
    }
  >();
  for (const r of rosters) {
    for (const rt of r.routes) {
      for (const s of rt.stops) {
        const isEst = s.locationSource === 'address_estimate' || s.lat === null || s.lat === undefined;
        stopMap.set(s.employeeId, {
          rosterNumber: r.rosterNumber || `v${r.versionNumber || 1}`,
          cab: rt.routeName || rt.routeLabel,
          routeMode: getRouteModeLabel(rt.routingMode),
          eta: isEst ? `${formatTime12Hour(s.etaTime)} (est.)` : `${s.etaDate} ${formatTime12Hour(s.etaTime)}`,
          vehicle: rt.vehicleNumber || 'Pending Assignment',
          driver: rt.driverName || 'Pending Assignment',
          isEst,
          directKm: s.directDistanceKm,
          directMin: s.directDurationMin,
          detourKm: s.extraDetourKm,
        });
      }
    }
  }
  return employees.map((e) => {
    const assigned = stopMap.get(e.id);
    const vStatus = resolveEmployeeVerificationStatus(e);
    return {
      EmployeeCode: e.employeeCode.startsWith('AUTO-') ? 'Not Assigned' : e.employeeCode,
      Name: e.name,
      Phone: e.address?.mobile || '',
      OriginalAddress: e.address?.addressLine || `${e.locality || ''}${e.city ? `, ${e.city}` : ''}`.replace(/^,\s*/, ''),
      City: e.city,
      Locality: e.locality || '',
      ServiceType: e.serviceType,
      GeocodeStatus: VERIFICATION_STATUS_LABELS[vStatus],
      LocationStatus: VERIFICATION_STATUS_LABELS[vStatus],
      HomeToOfficeRoadKm: assigned?.isEst ? 'Address-based estimate' : (assigned?.directKm ?? e.officeDistanceKm ?? 'Address-based estimate'),
      DirectTravelMin: assigned?.isEst ? 'Estimate' : (assigned?.directMin || e.officeDurationMin || 'Estimate'),
      ExtraDetourKm: assigned?.isEst ? '' : (assigned?.detourKm ?? ''),
      Status: e.status,
      RosterNumber: assigned?.rosterNumber || '-',
      AssignedCab: assigned?.cab || 'Unassigned',
      RouteMode: assigned?.routeMode || '-',
      Vehicle: assigned?.vehicle || '-',
      Driver: assigned?.driver || '-',
      PickupETA: assigned?.eta || '-',
    };
  });
}

export function buildDriverRouteSheetRows(roster: Roster, companyName: string) {
  const rows: Record<string, string | number>[] = [];
  for (const r of roster.routes) {
    const sortedStops = [...r.stops].sort((a, b) => a.sequence - b.sequence);
    const startingPoint =
      roster.tripType === 'drop'
        ? r.officeName
        : sortedStops[0]?.originalAddress || sortedStops[0]?.locality || 'Stop 1';
    const finalDestination =
      roster.tripType === 'pickup'
        ? r.officeName
        : sortedStops[sortedStops.length - 1]?.originalAddress || sortedStops[sortedStops.length - 1]?.locality || 'Last Stop';
    const cabType = getCabSeatBadge(r.capacity);
    for (const s of sortedStops) {
      const stopIsEstimate = s.locationSource === 'address_estimate' || s.lat === null || s.lat === undefined;
      rows.push({
        Company: companyName,
        RosterNumber: roster.rosterNumber || `v${roster.versionNumber || 1}`,
        RosterDate: roster.rosterDate,
        Shift: roster.shiftName,
        TripType: roster.tripType.toUpperCase(),
        RoutePlanningStatus: getRouteModeLabel(r.routingMode),
        SequenceMethod: getSequenceMethodLabel(r.sequenceMethod),
        CabNumber: r.routeLabel,
        CabType: cabType,
        VehicleType: r.vehicleType || r.recommendedCabType || cabType,
        VehicleNumber: r.vehicleNumber || 'Pending Assignment',
        DriverName: r.driverName || 'Pending Assignment',
        DriverPhone: r.driverPhone || '',
        StartingPoint: startingPoint,
        FinalDestination: finalDestination,
        StopSequence: s.sequence,
        EmployeeName: s.employeeName,
        Gender: s.gender ? s.gender.charAt(0).toUpperCase() + s.gender.slice(1) : 'Unspecified',
        DropPriority: s.dropPriority || 'unspecified',
        DropGroup: roster.tripType === 'drop' ? getDropGroupLabel(s.dropPriority, s.gender) : 'PICKUP',
        LastDrop: roster.tripType === 'drop' && (s.isLastDrop || s.sequence === sortedStops[sortedStops.length - 1]?.sequence) ? 'LAST DROP' : '',
        EmployeeCode: s.employeeCode,
        EmployeePhone: s.phone || s.mobileMasked || '',
        StopAddress: s.originalAddress || `${s.locality}, ${s.city}`,
        PickupAddress: s.originalAddress || `${s.locality}, ${s.city}`,
        PickupDate: s.etaDate,
        PickupTime: stopIsEstimate ? `${formatTime12Hour(s.etaTime)} (est.)` : formatTime12Hour(s.etaTime),
        OfficeDestination: r.officeName,
        OfficeETA: `${r.officeArrivalDate} ${formatTime12Hour(r.officeArrivalTime)}`,
      });
    }
  }
  return rows;
}

export function exportCabWiseRosterPdf(
  roster: Roster,
  companyName: string,
  meta?: { cin?: string; officeAddress?: string }
) {
  const doc = new jsPDF({ orientation: 'portrait' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const isDrop = roster.tripType === 'drop';
  const officeLine = meta?.officeAddress || roster.officeName;
  const headerSubtitle = meta?.cin
    ? `${companyName}  |  CIN: ${meta.cin}`
    : companyName;

  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, pageWidth, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(12);
  doc.text(`${headerSubtitle}`, 14, 9.5);
  doc.setFontSize(8.2);
  doc.setTextColor(245, 197, 24);
  doc.text(
    `DRIVER-READY ${roster.tripType.toUpperCase()} ROSTER (${roster.rosterNumber || `v${roster.versionNumber || 1}`}) | ${roster.status.toUpperCase()} | Date: ${roster.rosterDate} | Shift: ${roster.shiftName}`,
    14,
    15.5
  );
  doc.setFontSize(7.2);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Policy: ${isDrop ? (roster.femaleFirstPolicy !== false ? 'Female-First, Male-Last Drop' : 'Standard Route Order') : 'Pickup Optimization'} | Cab Mode: ${(roster.cabSelectionMode || 'auto').toUpperCase()} | ${getRouteModeLabel(roster.routingMode)}`,
    14,
    20.5
  );
  doc.text(`Office Base: ${officeLine}`, 14, 25.5, { maxWidth: pageWidth - 28 });

  let y = 37;
  roster.routes.forEach((rt, idx) => {
    if (y > 220 && idx > 0) {
      doc.addPage();
      y = 18;
    }
    const sortedStops = [...rt.stops].sort((a, b) => a.sequence - b.sequence);
    const isProv = rt.routingMode === 'address_provisional' || rt.geometrySource === 'address_estimate';
    const cabType = getCabSeatBadge(rt.capacity);
    const endpointLine =
      roster.tripType === 'pickup'
        ? `Final destination: ${officeLine}`
        : `Starting point: ${officeLine}`;

    doc.setFillColor(241, 245, 249);
    doc.rect(14, y - 4, pageWidth - 28, 13.5, 'F');
    doc.setTextColor(11, 31, 58);
    doc.setFontSize(9.2);
    doc.text(
      `VEHICLE ${String(idx + 1).padStart(2, '0')} — ${cabType.toUpperCase()}  |  ${rt.routeName || rt.routeLabel}  (${sortedStops.length}/${rt.capacity})`,
      16,
      y + 0.5
    );
    doc.setFontSize(7.1);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Reg: ${rt.vehicleNumber || 'Pending'} | Driver: ${rt.driverName || 'Pending'}${rt.driverPhone ? ` (${rt.driverPhone})` : ''} | ${getSequenceMethodLabel(rt.sequenceMethod)} | ${
        isProv || rt.totalDistanceKm <= 0
          ? 'Distance: Address-based estimate'
          : `Distance: ${rt.totalDistanceKm} km · ${rt.totalDurationMin} min`
      }`,
      16,
      y + 4.6
    );
    doc.text(endpointLine, 16, y + 8.3, { maxWidth: pageWidth - 32 });

    let tableY = y + 11.5;

    if (isDrop) {
      // Strictly preserve saved sequence order while visually grouping contiguous sections
      const tableBody: (string | number)[][] = [];
      let lastGroup = '';
      sortedStops.forEach((s, sIdx) => {
        const isEst = s.locationSource === 'address_estimate' || s.lat === null || s.lat === undefined;
        const grp = getDropGroupLabel(s.dropPriority, s.gender);
        const isLast = s.isLastDrop || sIdx === sortedStops.length - 1;
        if (grp !== lastGroup) {
          tableBody.push([
            {
              content:
                grp === 'FEMALE DROP'
                  ? 'FEMALE EMPLOYEE DROPS'
                  : grp === 'MALE DROP'
                  ? 'MALE EMPLOYEE DROPS'
                  : 'GENDER REVIEW NEEDED (UNSPECIFIED)',
              colSpan: 6,
              styles: {
                fillColor:
                  grp === 'FEMALE DROP'
                    ? [253, 242, 248]
                    : grp === 'MALE DROP'
                    ? [241, 245, 249]
                    : [254, 243, 199],
                textColor:
                  grp === 'FEMALE DROP'
                    ? [157, 23, 77]
                    : grp === 'MALE DROP'
                    ? [15, 23, 42]
                    : [146, 64, 14],
                fontStyle: 'bold',
                fontSize: 6.8,
              },
            } as unknown as string,
          ]);
          lastGroup = grp;
        }
        tableBody.push([
          `#${s.sequence}${isLast ? ' LAST' : ''}`,
          `${s.employeeName}${isLast ? ' [LAST DROP]' : ''}`,
          s.gender ? s.gender.charAt(0).toUpperCase() + s.gender.slice(1) : 'Review',
          s.phone || s.mobileMasked || '-',
          s.originalAddress || `${s.locality}, ${s.city}`,
          isEst ? 'Address est.' : (s.directDistanceKm !== undefined ? `GPS ${s.directDistanceKm} km` : 'GPS'),
        ]);
      });

      autoTable(doc, {
        startY: tableY,
        head: [['Stop', 'Employee', 'Gender', 'Phone', 'Residential Address', 'Basis']],
        body: tableBody,
        styles: { fontSize: 7.3, cellPadding: 1.9 },
        headStyles: { fillColor: [11, 31, 58], textColor: [255, 255, 255] },
        columnStyles: { 0: { cellWidth: 16 }, 2: { cellWidth: 15 }, 4: { cellWidth: 66 } },
        margin: { left: 14, right: 14 },
      });
    } else {
      autoTable(doc, {
        startY: tableY,
        head: [['Stop', 'Employee', 'Phone', 'Residential Address', 'Location Basis', 'Status']],
        body: sortedStops.map((s) => {
          const isEst = s.locationSource === 'address_estimate' || s.lat === null || s.lat === undefined;
          return [
            `#${s.sequence}`,
            s.employeeName,
            s.phone || s.mobileMasked || '-',
            s.originalAddress || `${s.locality}, ${s.city}`,
            isEst ? 'Address-based est.' : (s.directDistanceKm !== undefined ? `GPS (${s.directDistanceKm} km)` : 'GPS'),
            s.pickupStatus || 'pending',
          ];
        }),
        styles: { fontSize: 7.4, cellPadding: 2 },
        headStyles: { fillColor: [11, 31, 58], textColor: [255, 255, 255] },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: { 3: { cellWidth: 70 } },
        margin: { left: 14, right: 14 },
      });
    }

    const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 32;
    if (isDrop && rt.hasPolicyViolation) {
      doc.setTextColor(185, 28, 28);
      doc.setFontSize(7.2);
      doc.text('WARNING: Current stop order violates Female-First, Male-Last drop policy.', 14, lastY + 3.8);
      y = lastY + 11;
    } else {
      y = lastY + 9;
    }
  });

  if (roster.unassigned.length > 0) {
    if (y > 230) {
      doc.addPage();
      y = 18;
    }
    doc.setTextColor(180, 83, 9);
    doc.setFontSize(9.2);
    doc.text(`Unassigned Employees (${roster.unassigned.length})`, 14, y);
    autoTable(doc, {
      startY: y + 3.5,
      head: [['Employee', 'City', 'Original Address', 'Reason']],
      body: roster.unassigned.map((u) => [u.employeeName, u.city, u.originalAddress || '-', u.reasonMessage]),
      styles: { fontSize: 7.4, cellPadding: 2 },
      headStyles: { fillColor: [180, 83, 9], textColor: [255, 255, 255] },
      margin: { left: 14, right: 14 },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 24) + 10;
  }

  // Driver / Transport Supervisor Signature & Remarks block
  if (y > 250) {
    doc.addPage();
    y = 22;
  }
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, pageWidth - 28, 28);
  doc.setTextColor(71, 85, 105);
  doc.setFontSize(7.5);
  doc.text('Driver Remarks / Incident Notes:', 17, y + 6);
  doc.line(17, y + 14, pageWidth - 17, y + 14);
  doc.text('Driver Signature & Time: _____________________________', 17, y + 23);
  doc.text('Transport Supervisor Signature: ______________________', pageWidth / 2 + 2, y + 23);

  doc.save(`smartcab_cabwise_roster_${roster.rosterNumber || `v${roster.versionNumber || 1}`}_${roster.rosterDate}.pdf`);
}

export function exportDriverRouteSheetPdf(roster: Roster, companyName: string) {
  const rows = buildDriverRouteSheetRows(roster, companyName);
  exportTableToPdf(
    `smartcab_driver_sheet_${roster.rosterDate}.pdf`,
    `${companyName} — Driver Route Sheet`,
    `Date: ${roster.rosterDate} · Shift: ${roster.shiftName} · Office: ${roster.officeName}`,
    ['Cab', 'Vehicle', 'Driver', 'Phone', 'Stop', 'Employee', 'Address', 'ETA'],
    rows.map((r) => [
      r.CabNumber,
      r.VehicleNumber,
      r.DriverName,
      r.DriverPhone,
      r.StopSequence,
      r.EmployeeName,
      r.PickupAddress,
      `${r.PickupTime} (${r.PickupDate})`,
    ])
  );
}

