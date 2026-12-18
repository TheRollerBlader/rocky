"""Boundary condition and physical monotonicity tests for rocky RK4 flight physics."""

import pytest

from rk4_physics import (
    MotorThrustCurve,
    RocketParameters,
    ThrustPoint,
    parse_eng_content,
    simulate_rocket_flight,
)

BASE_ENG = """
; AeroTech F32 test fixture
F32 29 124 P 0.0358 0.0825 AT
  0.000 0.0
  0.050 36.0
  0.150 42.0
  0.800 32.0
  1.500 0.0
"""


def _base_rocket(**overrides: float) -> RocketParameters:
    params = dict(
        dry_mass_kg=0.550,
        cross_section_area_m2=3.14159 * (0.056 / 2) ** 2,
        cd_power=0.45,
        cd_coast=0.42,
        parachute_area_m2=0.25,
        parachute_cd=1.5,
        main_deploy_altitude_m=120.0,
    )
    params.update(overrides)
    return RocketParameters(**params)


def test_parse_eng_content_rejects_missing_or_short_header() -> None:
    with pytest.raises(ValueError, match="missing motor specification"):
        parse_eng_content("; comment only\n   \n")

    with pytest.raises(ValueError, match="expected >= 7 tokens"):
        parse_eng_content("F32 29 124\n0.1 20.0\n")


def test_motor_thrust_curve_edge_cases() -> None:
    empty = MotorThrustCurve("E0", 18.0, 70.0, "0", 0.01, 0.02, [])
    assert empty.burn_time == 0.0
    assert empty.total_impulse == 0.0
    assert empty.thrust_at(0.5) == 0.0

    step = MotorThrustCurve(
        "STEP",
        24.0,
        90.0,
        "P",
        0.02,
        0.05,
        [ThrustPoint(0.0, 20.0), ThrustPoint(0.0, 40.0), ThrustPoint(1.0, 0.0)],
    )
    assert step.thrust_at(-0.1) == 0.0
    assert step.thrust_at(0.0) == 20.0
    assert step.thrust_at(1.01) == 0.0
    assert step.total_impulse == pytest.approx(20.0, abs=1e-6)


def test_flight_simulation_physical_monotonicity_invariants() -> None:
    motor = parse_eng_content(BASE_ENG)

    light = simulate_rocket_flight(_base_rocket(dry_mass_kg=0.48), motor, dt=0.01)
    heavy = simulate_rocket_flight(_base_rocket(dry_mass_kg=0.72), motor, dt=0.01)
    assert light.apogee_altitude_m > heavy.apogee_altitude_m
    assert light.max_velocity_mps > heavy.max_velocity_mps

    small_chute = simulate_rocket_flight(_base_rocket(parachute_area_m2=0.14), motor, dt=0.01)
    large_chute = simulate_rocket_flight(_base_rocket(parachute_area_m2=0.42), motor, dt=0.01)
    assert large_chute.landing_velocity_mps < small_chute.landing_velocity_mps

    low_density = simulate_rocket_flight(_base_rocket(air_density=1.05), motor, dt=0.01)
    high_density = simulate_rocket_flight(_base_rocket(air_density=1.35), motor, dt=0.01)
    assert low_density.apogee_altitude_m > high_density.apogee_altitude_m
