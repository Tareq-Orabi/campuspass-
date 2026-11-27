from fastapi import APIRouter, HTTPException
from .sim_models import ExperimentReset, RunInput, SimulationInput, SimulationSnapshot, SimulationRun

router = APIRouter(prefix="/api/simulation", tags=["isolated-assignment-experiment"])


@router.get("/dataset", response_model=SimulationSnapshot, operation_id="getSimulationDataset")
def dataset():
    from .sim_store import get_dataset
    return get_dataset()


@router.post("/dataset/reset", response_model=SimulationSnapshot, operation_id="resetSimulationDataset")
def reset_dataset(body: ExperimentReset):
    from .sim_store import reset_fixture
    return reset_fixture(body)


@router.post("/snapshots", response_model=SimulationSnapshot, status_code=201, operation_id="createSimulationSnapshot")
def create_snapshot(body: SimulationInput):
    from .sim_store import save_snapshot
    if len(body.requests) > 24:
        raise HTTPException(422, "Custom CP-SAT snapshots support up to 24 legs. Use the Campus week preset for 300.")
    return save_snapshot(body)


@router.get("/snapshots/{snapshot_id}", response_model=SimulationSnapshot, operation_id="getSimulationSnapshot")
def get_snapshot(snapshot_id: str):
    from .sim_store import load_snapshot
    return load_snapshot(snapshot_id)


@router.post("/runs", response_model=SimulationRun, status_code=201, operation_id="createSimulationRun")
def run(body: RunInput):
    from .sim_store import execute_run
    return execute_run(body)


@router.get("/runs", response_model=list[SimulationRun], operation_id="listSimulationRuns")
def runs():
    from .sim_store import list_runs
    return list_runs()


@router.get("/runs/{run_id}", response_model=SimulationRun, operation_id="getSimulationRun")
def get_run(run_id: str):
    from .sim_store import load_run
    return load_run(run_id)
