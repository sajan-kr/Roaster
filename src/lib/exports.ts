import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { EmployeeFull, Roster, Vehicle } from './types.ts';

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

export function buildRosterExportRows(roster: Roster) {
  const rows: Record<string, string | number>[] = [];
  for (const r of roster.routes) {
    for (const s of r.stops) {
      rows.push({
        RosterDate: roster.rosterDate,
        Shift: roster.shiftName,
        TripType: roster.tripType,
        CabLabel: r.routeLabel,
        Vehicle: r.vehicleNumber,
        VehicleType: r.vehicleType,
        Driver: r.driverName,
        DriverPhone: r.driverPhone,
        StopSeq: s.sequence,
        EmployeeCode: s.employeeCode,
        EmployeeName: s.employeeName,
        Locality: s.locality,
        City: s.city,
        ETADate: s.etaDate,
        ETATime: s.etaTime,
        RideMin: s.cumulativeRideMin,
        DirectMin: s.directDurationMin,
        DetourRatio: s.detourRatio,
        Status: s.pickupStatus,
        OfficeArrival: `${r.officeArrivalDate} ${r.officeArrivalTime}`,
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

export function buildEmployeeReportRows(employees: EmployeeFull[], rosters: Roster[]) {
  const stopMap = new Map<string, { cab: string; eta: string; vehicle: string; driver: string }>();
  for (const r of rosters) {
    for (const rt of r.routes) {
      for (const s of rt.stops) {
        stopMap.set(s.employeeId, {
          cab: rt.routeLabel,
          eta: `${s.etaDate} ${s.etaTime}`,
          vehicle: rt.vehicleNumber,
          driver: rt.driverName,
        });
      }
    }
  }
  return employees.map((e) => {
    const assigned = stopMap.get(e.id);
    return {
      EmployeeCode: e.employeeCode,
      Name: e.name,
      City: e.city,
      Locality: e.locality || '',
      ServiceType: e.serviceType,
      GeocodeStatus: e.geocodeStatus,
      Status: e.status,
      AssignedCab: assigned?.cab || 'Unassigned',
      Vehicle: assigned?.vehicle || '-',
      Driver: assigned?.driver || '-',
      PickupETA: assigned?.eta || '-',
    };
  });
}

export function buildDriverRouteSheetRows(roster: Roster, companyName: string) {
  const rows: Record<string, string | number>[] = [];
  for (const r of roster.routes) {
    for (const s of r.stops) {
      rows.push({
        Company: companyName,
        RosterDate: roster.rosterDate,
        Shift: roster.shiftName,
        TripType: roster.tripType.toUpperCase(),
        CabNumber: r.routeLabel,
        VehicleNumber: r.vehicleNumber,
        DriverName: r.driverName,
        DriverPhone: r.driverPhone,
        StopSequence: s.sequence,
        EmployeeName: s.employeeName,
        EmployeeCode: s.employeeCode,
        PickupAddress: `${s.locality}, ${s.city}`,
        PickupDate: s.etaDate,
        PickupTime: s.etaTime,
        OfficeDestination: r.officeName,
        OfficeETA: `${r.officeArrivalDate} ${r.officeArrivalTime}`,
      });
    }
  }
  return rows;
}

export function exportCabWiseRosterPdf(roster: Roster, companyName: string) {
  const doc = new jsPDF({ orientation: 'portrait' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text(`${companyName} — Cab-wise Roster`, 14, 12);
  doc.setFontSize(9);
  doc.setTextColor(245, 197, 24);
  doc.text(
    `Date: ${roster.rosterDate}  |  Shift: ${roster.shiftName}  |  Trip: ${roster.tripType.toUpperCase()}  |  Office: ${roster.officeName}`,
    14,
    19
  );

  let y = 32;
  roster.routes.forEach((rt, idx) => {
    if (y > 240 && idx > 0) {
      doc.addPage();
      y = 18;
    }
    doc.setTextColor(11, 31, 58);
    doc.setFontSize(10);
    doc.text(
      `${rt.routeLabel}  |  ${rt.vehicleNumber} (${rt.vehicleType})  |  Driver: ${rt.driverName} (${rt.driverPhone})`,
      14,
      y
    );
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Distance: ${rt.totalDistanceKm} km  |  Duration: ${rt.totalDurationMin} min  |  ${rt.tripType === 'pickup' ? 'Office Arrival' : 'Departure'}: ${rt.officeArrivalDate} ${rt.officeArrivalTime}`,
      14,
      y + 5
    );

    autoTable(doc, {
      startY: y + 8,
      head: [['Stop', 'Employee', 'Code', 'Address', 'ETA']],
      body: rt.stops.map((s) => [
        `#${s.sequence}`,
        s.employeeName,
        s.employeeCode,
        `${s.locality}, ${s.city}`,
        `${s.etaTime} (${s.etaDate})`,
      ]),
      styles: { fontSize: 8, cellPadding: 2.2 },
      headStyles: { fillColor: [29, 78, 216], textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 14, right: 14 },
    });

    const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 30;
    y = lastY + 10;
  });

  doc.save(`smartcab_cabwise_roster_${roster.rosterDate}.pdf`);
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

