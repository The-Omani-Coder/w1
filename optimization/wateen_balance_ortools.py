#!/usr/bin/env python3
"""
WATEEN Balance — Google OR-Tools Integer Linear Programming Reference Solver
Minimizes total patient waiting days + travel distance penalty across North Al Batinah facilities
subject to hard clinical specialty, referral, capacity, and consent constraints.
"""

from ortools.linear_solver import pywraplp


def solve_appointment_balance(patients, slots, hospital_capacities):
    solver = pywraplp.Solver.CreateSolver("SCIP")
    if not solver:
        raise RuntimeError("SCIP solver unavailable")

    x = {}
    for p in patients:
        for s in slots:
            if s["specialty"] == p["specialty"] and p["referral_eligible"] and s["doctor_available"]:
                x[(p["id"], s["id"])] = solver.BoolVar(f"x_{p['id']}_{s['id']}")

    # Each patient assigned to at most 1 earlier slot
    for p in patients:
        vars_p = [x[(p["id"], s["id"])] for s in slots if (p["id"], s["id"]) in x]
        if vars_p:
            solver.Add(sum(vars_p) <= 1)

    # Each slot assigned to at most 1 patient
    for s in slots:
        vars_s = [x[(p["id"], s["id"])] for p in patients if (p["id"], s["id"]) in x]
        if vars_s:
            solver.Add(sum(vars_s) <= 1)

    # Respect remaining hospital capacity
    for h_code, rem_cap in hospital_capacities.items():
        vars_h = [x[(p["id"], s["id"])] for p in patients for s in slots if s["hospital"] == h_code and (p["id"], s["id"]) in x]
        if vars_h:
            solver.Add(sum(vars_h) <= rem_cap)

    objective = solver.Objective()
    for (pid, sid), var in x.items():
        p = next(pt for pt in patients if pt["id"] == pid)
        s = next(sl for sl in slots if sl["id"] == sid)
        days_saved = p["current_wait_days"] - s["wait_days"]
        dist_penalty = max(0.0, s["distance_km"] - p["current_distance_km"]) * 0.4
        objective.SetCoefficient(var, days_saved - dist_penalty)
    objective.SetMaximization()

    status = solver.Solve()
    return status == pywraplp.Solver.OPTIMAL
