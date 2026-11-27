from datetime import datetime, time
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, field_validator, model_validator


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DaySchedule(Input):
    weekday: StrictInt
    pickup_time: str
    arrival_time: str
    return_time: str
    return_arrival_time: str
    directions: list[Literal["outbound", "return"]] = Field(min_length=1, max_length=2)


class PlanInput(Input):
    directions: list[Literal["outbound", "return"]] = Field(default_factory=lambda: ["outbound", "return"], min_length=1, max_length=2)
    day_schedules: list[DaySchedule] = Field(default_factory=list, max_length=5)
    home: str = Field(min_length=3, max_length=120)
    mode: Literal["standard", "flex"]
    service_days: list[StrictInt] = Field(min_length=1, max_length=7)
    pickup_time: str
    arrival_time: str
    return_time: str
    return_arrival_time: str
    flex_minutes: StrictInt = Field(ge=10, le=20)
    flex_accepted: StrictBool
    prefer_familiar_driver: StrictBool

    @field_validator("home")
    @classmethod
    def clean_home(cls, value):
        if len(value.strip()) < 3:
            raise ValueError("Enter a home location with at least 3 characters")
        return value.strip()

    @field_validator("service_days")
    @classmethod
    def valid_days(cls, value):
        if any(day not in {6, 0, 1, 2, 3} for day in value) or len(set(value)) != len(value):
            raise ValueError("Select unique Sunday–Thursday service days (Sunday=6, Monday=0 through Thursday=3)")
        return sorted(value)

    @field_validator("pickup_time", "arrival_time", "return_time", "return_arrival_time")
    @classmethod
    def valid_time(cls, value):
        parsed = time.fromisoformat(value)
        if len(value) != 5 or parsed.tzinfo is not None:
            raise ValueError("Use HH:mm in Asia/Amman")
        return value

    @model_validator(mode="after")
    def valid_schedule(self):
        if self.mode == "flex" and not self.flex_accepted:
            raise ValueError("Explicitly accept the Flex pickup window")
        overrides = {item.weekday: item for item in self.day_schedules}
        if len(overrides) != len(self.day_schedules) or not set(overrides).issubset(self.service_days):
            raise ValueError("Each schedule override must match one selected weekday")
        window = self.flex_minutes if self.mode == "flex" else 0
        for weekday in self.service_days:
            item = overrides.get(weekday, self)
            if len(set(item.directions)) != len(item.directions):
                raise ValueError("Choose each direction once")
            for start, end, direction in ((item.pickup_time, item.arrival_time, "outbound"), (item.return_time, item.return_arrival_time, "return")):
                if direction not in item.directions:
                    continue
                self.valid_time(start)
                self.valid_time(end)
                pickup, deadline = time.fromisoformat(start), time.fromisoformat(end)
                duration = 60 * (deadline.hour - pickup.hour) + deadline.minute - pickup.minute
                if duration < window + 35:
                    raise ValueError(f"{direction.title()} deadline must allow the pickup window plus 35 minutes travel")
            if len(item.directions) == 2 and item.return_time <= item.arrival_time:
                raise ValueError("Return pickup must be after campus arrival")
        return self


class ClockInput(Input):
    now: datetime

    @field_validator("now")
    @classmethod
    def require_offset(cls, value):
        if value.utcoffset() is None:
            raise ValueError("A timezone offset is required")
        if not 2020 <= value.year <= 2100:
            raise ValueError("Demo year must be between 2020 and 2100")
        return value


class ResetInput(Input):
    confirm: Literal["RESET_DEMO"]


class HealthStatus(BaseModel):
    status: str
    database: str
    simulated: bool


class Trip(BaseModel):
    id: str
    plan_id: str
    student_id: str
    direction: Literal["outbound", "return"]
    origin: str
    destination: str
    service_day: str
    pickup_at: str
    pickup_window_end: str
    arrival_deadline: str
    mode: Literal["standard", "flex"]
    status: str
    fare_fils: int
    distance_metres: int
    duration_seconds: int
    preferred_driver_id: str
    driver_id: str | None
    offer_id: str | None
    evening_confirmed_at: str | None = None
    final_confirmed_at: str | None = None
    final_confirmed_by: str | None = None
    dispatched_at: str | None = None
    completed_at: str | None = None
    cancelled_at: str | None = None
    evening_opens_at: str = ""
    evening_deadline: str = ""
    final_opens_at: str = ""
    final_deadline: str = ""
    dispatch_at: str = ""
    dispatch_deadline: str = ""
    completion_at: str = ""
    completing_driver_id: str | None = None
    withdrawn_driver_ids: list[str] = Field(default_factory=list)


class Plan(PlanInput):
    id: str
    student_id: str


class Driver(BaseModel):
    id: str
    name: str
    vehicle: str
    plate: str
    familiar: bool
    status: str
    personal_daily_cap: int = 6
    rating: float
    eligible: bool = True
    capacity: int = 1
    replacement_risk_bps: int = 1000
    payout_balance_fils: int = 0


class Student(BaseModel):
    id: str
    name: str
    university: str
    home: str


class WalletEntry(BaseModel):
    id: str
    student_id: str
    amount_fils: int
    kind: str
    created_at: str
    trip_id: str | None
    held_delta_fils: int = 0
    original_debit_id: str | None = None
    effect_key: str = ""


class DemoState(BaseModel):
    snapshot_id: str
    snapshot_version: int
    settings_version: int
    travel_matrix_version: int
    clock_now: str
    timezone: str
    simulated: bool
    student: Student
    wallet_balance_fils: int
    wallet_entries: list[WalletEntry]
    trips: list[Trip]
    drivers: list[Driver]
    plans: list[Plan]
    offers: list["Offer"] = Field(default_factory=list)
    events: list["TripEvent"] = Field(default_factory=list)
    holds: list["CreditHold"] = Field(default_factory=list)
    driver_payouts: list["DriverPayout"] = Field(default_factory=list)
    settings: "DemoSettings" = Field(default_factory=lambda: DemoSettings())
    wallet_held_fils: int = 0
    wallet_available_fils: int = 0
    unused_credit_liability_fils: int = 0
    platform_balance_fils: int = 0
    platform_contribution_fils: int = 0
    pricing_fixture: "PricingFixture | None" = None


class DemoSettings(BaseModel):
    demo_assumptions: bool = True
    commission_bps: int = 1500
    driver_operating_cost_fils: int = 1200
    pickup_cost_fils: int = 400
    platform_variable_cost_fils: int = 200
    campus_fare_fils: int = 4700
    travel_to_pickup_seconds: int = 600
    dispatch_buffer_seconds: int = 300
    final_response_window_seconds: int = 1800
    evening_open_hour: int = 18
    evening_deadline_hour: int = 22
    offer_valid_seconds: int = 1800
    minimum_driver_contribution_fils: int = 2000
    minimum_platform_contribution_fils: int = 500
    maximum_replacement_risk_bps: int = 3000
    late_cancellation_fees_enabled: bool = False
    additional_ai_cost_fils: int | None = None
    confirmation_policy: str = "Student confirms the prior evening and can give the final response before dispatch. The assigned driver may record the final check on their behalf."


class PriceBreakdown(BaseModel):
    fare_fils: int
    commission_bps: int
    driver_operating_cost_fils: int
    pickup_cost_fils: int
    platform_variable_cost_fils: int
    fee_fils: int
    payout_fils: int
    driver_contribution_fils: int
    platform_contribution_before_ai_fils: int
    additional_ai_cost_fils: int | None


class PricingFixture(BaseModel):
    reference: PriceBreakdown
    campus: PriceBreakdown
    verified: bool


class Offer(BaseModel):
    id: str
    trip_id: str
    proposed_driver_id: str | None
    price: PriceBreakdown
    expires_at: str
    student_accepted_at: str | None = None
    driver_accepted_at: str | None = None
    status: str = "offered"
    replacement: bool = False
    reason: str | None = None


class TripEvent(BaseModel):
    id: str
    trip_id: str
    simulated_at: str
    action: str
    message: str
    driver_id: str | None = None


class CreditHold(BaseModel):
    id: str
    trip_id: str
    amount_fils: int
    status: Literal["open", "released", "captured"]


class DriverPayout(BaseModel):
    id: str
    trip_id: str
    driver_id: str
    amount_fils: int
    created_at: str
    debit_id: str
    effect_key: str


class TripAction(Input):
    action: Literal[
        "quote", "accept_price", "accept_payout", "activate",
        "evening_confirm", "final_confirm", "student_final_confirm", "decline", "dispatch", "complete",
        "cancel", "withdraw", "resolve_replacement", "refund",
    ]
    request_key: str = Field(min_length=1, max_length=120)
    offer_id: str | None = None
    driver_id: str | None = None
    accepted_amount_fils: StrictInt | None = None
    reason: str | None = Field(default=None, max_length=300)


class ClockCheckpoint(Input):
    trip_id: str
    checkpoint: Literal["evening", "final", "dispatch", "completion", "replacement_cutoff"]


DemoState.model_rebuild()
