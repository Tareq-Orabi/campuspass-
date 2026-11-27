from datetime import datetime
from typing import Literal
from pydantic import Field, StrictBool, StrictInt, model_validator, field_validator
from .models import Input, DemoSettings, PriceBreakdown
from .seed import AMMAN


class SimPolicy(DemoSettings):
    commission_bps: StrictInt = Field(default=1500, ge=0, le=10000)
    driver_operating_cost_fils: StrictInt = Field(default=1200, ge=0)
    platform_variable_cost_fils: StrictInt = Field(default=200, ge=0)
    dispatch_buffer_seconds: StrictInt = Field(default=300, ge=0, le=3600)
    minimum_driver_contribution_fils: StrictInt = Field(default=2000, ge=0)
    minimum_platform_contribution_fils: StrictInt = Field(default=500, ge=0)
    maximum_replacement_risk_bps: StrictInt = Field(default=3000, ge=0, le=10000)
    pickup_cost_fils_per_km: int = Field(default=80, ge=0, le=10000)
    extra_pickup_tolerance_seconds: int = Field(default=120, ge=0, le=600)
    three_hour_gap_comparison: bool = False
    opportunity_week_starts: str = "Sunday in Asia/Amman"


class SimRequest(Input):
    id: str = Field(min_length=1, max_length=80)
    order: StrictInt = Field(ge=0)
    student_name: str
    origin: str
    destination: str
    pickup_at: datetime
    pickup_window_end: datetime
    arrival_deadline: datetime
    duration_seconds: StrictInt = Field(gt=0, le=86400)
    ride_distance_metres: StrictInt = Field(ge=0)
    mode: Literal["standard", "flex"] = "standard"
    flex_accepted: StrictBool = False
    fare_fils: StrictInt = Field(default=4700, ge=0)
    preferred_driver_id: str | None = None

    @model_validator(mode="after")
    def schedule(self):
        for stamp in (self.pickup_at, self.pickup_window_end, self.arrival_deadline):
            if stamp.utcoffset() is None:
                raise ValueError("Every request timestamp requires a timezone offset")
        window = (self.pickup_window_end - self.pickup_at).total_seconds()
        if self.mode == "standard" and window != 0:
            raise ValueError("Standard pickup is fixed")
        if self.mode == "flex" and (not self.flex_accepted or not 600 <= window <= 1200):
            raise ValueError("Flex requires explicit acceptance of a 10–20 minute window")
        if self.arrival_deadline <= self.pickup_at:
            raise ValueError("Arrival deadline must follow pickup")
        if self.pickup_at.astimezone(AMMAN).date() != self.pickup_window_end.astimezone(AMMAN).date():
            raise ValueError("A Flex pickup window must stay within one Asia/Amman service day")
        return self


class SimDriver(Input):
    id: str
    name: str
    location: str
    available_from: datetime
    available_until: datetime
    personal_daily_cap: StrictInt = Field(default=6, ge=1, le=24)
    cap_accepted: StrictBool = True
    eligible: bool = True
    status: str = "available"
    capacity: int = Field(default=1, ge=0, le=8)
    replacement_risk_bps: int = Field(default=1000, ge=0, le=10000)

    @model_validator(mode="after")
    def availability(self):
        if self.available_from.utcoffset() is None or self.available_until.utcoffset() is None:
            raise ValueError("Availability requires timezone offsets")
        if self.available_until <= self.available_from:
            raise ValueError("Availability interval must be positive")
        return self


class SimPay(Input):
    driver_id: str
    request_id: str
    accepted_payout_fils: StrictInt = Field(ge=0)


class TravelEdge(Input):
    origin: str
    destination: str
    metres: StrictInt = Field(ge=0, le=1000000)
    seconds: StrictInt = Field(ge=0, le=86400)


class SimCommitment(Input):
    leg_id: str
    driver_id: str
    origin: str
    destination: str
    pickup_at: datetime
    end_at: datetime
    status: Literal["completed", "active", "hold"]
    expires_at: datetime | None = None

    @model_validator(mode="after")
    def timestamps(self):
        for stamp in (self.pickup_at, self.end_at, self.expires_at):
            if stamp is not None and stamp.utcoffset() is None:
                raise ValueError("Commitment timestamps require timezone offsets")
        if self.end_at <= self.pickup_at:
            raise ValueError("Commitment end must follow pickup")
        if self.status == "hold" and self.expires_at is None:
            raise ValueError("A driver reservation hold requires expiry")
        return self


class Opportunity(Input):
    leg_id: str
    driver_id: str
    service_day: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    suitable: bool = True

    @field_validator("service_day")
    @classmethod
    def valid_day(cls, value):
        datetime.strptime(value, "%Y-%m-%d")
        return value


class SimulationInput(Input):
    name: str = Field(default="Assignment micro fixture", max_length=100)
    simulated_now: datetime
    requests: list[SimRequest] = Field(max_length=300)
    drivers: list[SimDriver] = Field(min_length=1, max_length=12)
    accepted_pay: list[SimPay] = Field(max_length=3600)
    travel_matrix: list[TravelEdge] = Field(max_length=2000)
    commitments: list[SimCommitment] = Field(default_factory=list, max_length=500)
    opportunities: list[Opportunity] = Field(default_factory=list, max_length=1000)
    settings: SimPolicy = Field(default_factory=SimPolicy)

    @model_validator(mode="after")
    def references(self):
        if self.simulated_now.utcoffset() is None:
            raise ValueError("The simulated clock requires an offset")
        request_ids = [r.id for r in self.requests]
        driver_ids = [d.id for d in self.drivers]
        if len(set(request_ids)) != len(request_ids) or len(set(driver_ids)) != len(driver_ids):
            raise ValueError("Request and driver IDs must be unique")
        pairs = [(p.driver_id, p.request_id) for p in self.accepted_pay]
        edges = [(e.origin, e.destination) for e in self.travel_matrix]
        if len(set(pairs)) != len(pairs) or len(set(edges)) != len(edges):
            raise ValueError("Pay acceptances and travel edges must be unique")
        if any(p.driver_id not in driver_ids or p.request_id not in request_ids for p in self.accepted_pay):
            raise ValueError("Pay acceptance references an unknown driver/request")
        if any(c.driver_id not in driver_ids for c in self.commitments) or any(o.driver_id not in driver_ids for o in self.opportunities):
            raise ValueError("History references an unknown driver")
        owners = {}
        for c in self.commitments:
            if c.status == "hold" and c.expires_at <= self.simulated_now:
                continue
            if c.leg_id in owners and owners[c.leg_id] != c.driver_id:
                raise ValueError("A distinct committed leg cannot have two drivers")
            owners[c.leg_id] = c.driver_id
        return self


class SimulationSnapshot(SimulationInput):
    snapshot_id: str
    snapshot_version: int
    settings_version: int
    travel_matrix_version: int
    dataset_id: str
    input_hash: str
    immutable: bool = True
    simulated: bool = True


class ExperimentReset(Input):
    confirm: Literal["RESET_EXPERIMENT"]
    extra_pickup_tolerance_seconds: StrictInt = Field(default=120, ge=0, le=600)
    three_hour_gap_comparison: StrictBool = False


class RunInput(Input):
    snapshot_id: str
    method: Literal["baseline", "optimized"]
    time_limit_seconds: float = Field(default=3, ge=0.1, le=10)


class Assignment(Input):
    request_id: str
    driver_id: str
    driver_name: str
    student_name: str
    service_day: str
    pickup_at: str
    end_at: str
    predecessor_leg_id: str | None
    pickup_origin: str
    pickup_distance_metres: int
    pickup_duration_seconds: int
    pickup_cost_fils: int
    price: PriceBreakdown
    existing_daily_count: int
    daily_count_after: int
    personal_daily_cap: int
    distribution_target: int
    above_target: bool
    above_target_benefit: str | None
    suitable_weekly_opportunities: int
    continuity_preferred: bool
    decision_note: str


class Unserved(Input):
    request_id: str
    reasons: list[str]


class DriverImpact(Input):
    driver_id: str
    driver_name: str
    assigned_legs: int
    pickup_distance_metres: int
    pickup_duration_seconds: int
    pickup_cost_fils: int
    payout_fils: int
    driver_contribution_fils: int
    suitable_weekly_opportunities: int
    above_target_assignments: int


class RunTotals(Input):
    served_requests: int
    unserved_requests: int
    pickup_distance_metres: int
    pickup_duration_seconds: int
    pickup_cost_fils: int
    fares_fils: int
    payouts_fils: int
    driver_contribution_fils: int
    platform_contribution_before_ai_fils: int
    additional_ai_cost_fils: int | None = None


class SimulationRun(Input):
    run_id: str
    analysis_id: str
    snapshot_id: str
    snapshot_version: int
    settings_version: int
    travel_matrix_version: int
    input_hash: str
    method: str
    status: str
    solver_status: str
    elapsed_seconds: float
    time_limit_seconds: float
    simulated: bool = True
    live_bookings_unchanged: bool = True
    assignments: list[Assignment]
    unserved: list[Unserved]
    totals: RunTotals
    per_driver_impact: list[DriverImpact]
    policy_notes: list[str]
