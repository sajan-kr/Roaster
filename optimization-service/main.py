"""FastAPI wrapper exposing SmartCab's Google OR-Tools CVRPTW optimization endpoint."""

import os
from typing import List
import httpx
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from optimizer import solve_cvrptw_ortools

app = FastAPI(title="SmartCab OR-Tools Optimization Service", version="1.0.0")

OSRM_BASE_URL = os.getenv("OSRM_BASE_URL", "https://router.project-osrm.org").rstrip("/")


class Coordinate(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)


class OptimizeRequest(BaseModel):
    office: Coordinate
    employees: List[Coordinate]
    vehicle_capacities: List[int]
    max_ride_duration_min: int = Field(60, ge=15, le=180)
    service_time_min: int = Field(2, ge=0, le=10)


@app.get("/health")
async def health():
    return {"status": "ok", "engine": "Google OR-Tools CVRPTW"}


@app.post("/solve")
async def solve(req: OptimizeRequest):
    if not req.employees or not req.vehicle_capacities:
        raise HTTPException(status_code=400, detail="Employees and vehicle capacities are required.")

    points = [req.office] + req.employees
    coords_str = ";".join(f"{p.lng:.6f},{p.lat:.6f}" for p in points)
    url = f"{OSRM_BASE_URL}/table/v1/driving/{coords_str}?annotations=distance,duration"

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(url)
        if resp.status_code != 200:
            raise HTTPException(status_code=502, detail="Road matrix provider failed.")
        data = resp.json()

    distances_km = [[(val or 0) / 1000.0 for val in row] for row in data["distances"]]
    durations_min = [[(val or 0) / 60.0 for val in row] for row in data["durations"]]

    result = solve_cvrptw_ortools(
        duration_matrix_min=durations_min,
        distance_matrix_km=distances_km,
        vehicle_capacities=req.vehicle_capacities,
        max_ride_duration_min=req.max_ride_duration_min,
        service_time_min=req.service_time_min,
    )
    return {"routing_provider": "OSRM Road Matrix", "solver": "OR-Tools CVRPTW", **result}
