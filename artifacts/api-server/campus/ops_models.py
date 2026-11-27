from typing import Literal
from pydantic import BaseModel, Field, StrictBool
from .models import Input

Dataset = Literal["micro", "campus-week"]
ToolName = Literal["get_operational_snapshot", "evaluate_current_plan", "simulate_plan",
                   "evaluate_economics", "compare_scenarios", "save_recommendation"]


class DatasetAction(Input):
    dataset_id: Dataset = "micro"
    direct_only: StrictBool = False


class Availability(Input):
    available: StrictBool
    snapshot_id: str


class FixtureReset(Input):
    confirm: Literal["RESET_FIXTURE"]


class DriverStatus(BaseModel):
    id: str
    name: str
    available: bool


class BookedLeg(BaseModel):
    trip_id: str
    student: str
    driver_name: str
    fare_fils: int
    payout_fils: int
    pickup_at: str
    status: str


class WorkspaceView(BaseModel):
    dataset_id: Dataset
    name: str
    snapshot_id: str
    snapshot_version: int
    requested: int
    drivers: list[DriverStatus]
    booked: list[BookedLeg]
    held_fils: int
    available_credit_fils: int
    latest_analysis_id: str | None = None


class Metrics(BaseModel):
    requested: int
    served: int
    unserved: int
    on_time: int
    preferred_eligible_legs: int
    preferred_matches: int
    pickup_metres: int
    pickup_seconds: int
    pickup_cost_fils: int
    driver_contribution_fils: int
    platform_contribution_fils: int


class Comparison(BaseModel):
    baseline: Metrics
    optimized: Metrics
    selected_run_id: str
    pickup_saving_fils: int
    explanation: str


class PricingSummary(BaseModel):
    reference_fare_fils: int = 5000
    campus_fare_fils: int = 4700
    commission_bps: int = 1500
    savings_pct: float
    driver_gain_pct: float
    required_growth_pct: float
    prior_rides: int
    required_rides: int
    before_platform_fils: int
    after_platform_fils: int
    additional_ai_cost_fils: int | None = None


class ToolEvent(BaseModel):
    name: ToolName
    outcome: str


class Recommendation(BaseModel):
    id: str
    status: Literal["pending", "approved"]
    run_id: str
    booked_count: int = 0
    held_fils: int = 0


class Analysis(BaseModel):
    analysis_id: str
    dataset_id: Dataset
    snapshot_id: str
    snapshot_version: int
    settings_version: int
    travel_matrix_version: int
    input_hash: str
    status: Literal["running", "completed", "failed"]
    mode: Literal["direct", "model"] = "direct"
    note: str = ""
    explanation: str = ""
    trace: list[ToolEvent] = Field(default_factory=list)
    baseline_id: str | None = None
    optimized_id: str | None = None
    comparison: Comparison | None = None
    pricing: PricingSummary | None = None
    recommendation: Recommendation | None = None
    error: str | None = None
