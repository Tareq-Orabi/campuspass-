from fastapi import APIRouter, BackgroundTasks
from . import ops_analysis as jobs, ops_workspace as work
from .ops_models import Analysis, Availability, Dataset, DatasetAction, FixtureReset, WorkspaceView

router = APIRouter(prefix="/api/operations", tags=["operations"])


@router.get("/datasets/{dataset_id}", response_model=WorkspaceView, operation_id="getOperationsDataset")
def dataset(dataset_id: Dataset):
    return work.view(dataset_id)


@router.post("/datasets/{dataset_id}/reset", response_model=WorkspaceView, operation_id="resetOperationsDataset")
def reset(dataset_id: Dataset, body: FixtureReset):
    work.ensure_workspace(dataset_id, reset=True)
    return work.view(dataset_id)


@router.patch("/datasets/{dataset_id}/drivers/{driver_id}", response_model=WorkspaceView, operation_id="setFixtureAvailability")
def availability(dataset_id: Dataset, driver_id: str, body: Availability):
    return work.change_availability(dataset_id, driver_id, body)


@router.post("/analyses", status_code=202, response_model=Analysis, operation_id="startComparison")
def analyze(body: DatasetAction, background: BackgroundTasks):
    result, fresh = jobs.start_job(body.dataset_id, body.direct_only)
    if fresh:
        background.add_task(jobs.supervise, result["analysis_id"])
    return result


@router.get("/analyses/{analysis_id}", response_model=Analysis, operation_id="getComparison")
def status(analysis_id: str):
    return jobs.get_analysis(analysis_id)


@router.post("/analyses/{analysis_id}/recommendation", response_model=Analysis, operation_id="saveRecommendation")
def save(analysis_id: str):
    return jobs.save_pending(analysis_id)


@router.post("/analyses/{analysis_id}/approve", response_model=Analysis, operation_id="approveRecommendation")
def approve(analysis_id: str):
    return jobs.approve(analysis_id)
