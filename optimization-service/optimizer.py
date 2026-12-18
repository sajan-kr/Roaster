"""Google OR-Tools CVRPTW solver module for SmartCab external microservice."""

from typing import List, Dict, Any
from ortools.constraint_solver import pywrapcp, routing_enums_pb2


def solve_cvrptw_ortools(
    duration_matrix_min: List[List[float]],
    distance_matrix_km: List[List[float]],
    vehicle_capacities: List[int],
    max_ride_duration_min: int = 60,
    service_time_min: int = 2,
    time_limit_sec: int = 10,
) -> Dict[str, Any]:
    """Solve Capacitated Vehicle Routing Problem with Time Windows using OR-Tools.

    Index 0 is the office depot; indices 1..N are employee pickup stops.
    """
    num_locations = len(duration_matrix_min)
    num_vehicles = len(vehicle_capacities)
    depot = 0

    manager = pywrapcp.RoutingIndexManager(num_locations, num_vehicles, depot)
    routing = pywrapcp.RoutingModel(manager)

    # Convert floats to integer meters / seconds for OR-Tools
    dist_int = [[int(round(v * 1000)) for v in row] for row in distance_matrix_km]
    dur_int = [[int(round((v + (service_time_min if j != 0 and i != j else 0)) * 60)) for j, v in enumerate(row)] for i, row in enumerate(duration_matrix_min)]

    def distance_callback(from_index: int, to_index: int) -> int:
        return dist_int[manager.IndexToNode(from_index)][manager.IndexToNode(to_index)]

    transit_cb = routing.RegisterTransitCallback(distance_callback)
    routing.SetArcCostEvaluatorOfAllVehicles(transit_cb)

    def demand_callback(from_index: int) -> int:
        return 0 if manager.IndexToNode(from_index) == depot else 1

    demand_cb = routing.RegisterUnaryTransitCallback(demand_callback)
    routing.AddDimensionWithVehicleCapacity(
        demand_cb, 0, vehicle_capacities, True, "Capacity"
    )

    def time_callback(from_index: int, to_index: int) -> int:
        return dur_int[manager.IndexToNode(from_index)][manager.IndexToNode(to_index)]

    time_cb = routing.RegisterTransitCallback(time_callback)
    routing.AddDimension(
        time_cb, 0, max_ride_duration_min * 60, True, "Time"
    )

    # Allow dropping nodes with high penalty rather than failing silently
    penalty = 1_000_000
    for node in range(1, num_locations):
        routing.AddDisjunction([manager.NodeToIndex(node)], penalty)

    search_params = pywrapcp.DefaultRoutingSearchParameters()
    search_params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    search_params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    search_params.time_limit.seconds = time_limit_sec

    solution = routing.SolveWithParameters(search_params)
    if not solution:
        return {"status": "infeasible", "routes": [], "unassigned": list(range(1, num_locations))}

    routes = []
    assigned = set()
    for v_id in range(num_vehicles):
        idx = routing.Start(v_id)
        stops = []
        route_dist_m = 0
        while not routing.IsEnd(idx):
            node = manager.IndexToNode(idx)
            if node != depot:
                stops.append(node)
                assigned.add(node)
            prev_idx = idx
            idx = solution.Value(routing.NextVar(idx))
            route_dist_m += routing.GetArcCostForVehicle(prev_idx, idx, v_id)
        if stops:
            routes.append({
                "vehicle_index": v_id,
                "stop_node_indices": stops,
                "distance_km": round(route_dist_m / 1000.0, 2),
            })

    unassigned = [n for n in range(1, num_locations) if n not in assigned]
    return {"status": "ok", "routes": routes, "unassigned": unassigned}
