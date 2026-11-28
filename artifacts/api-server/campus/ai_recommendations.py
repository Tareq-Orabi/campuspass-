"""Read-only local LLM recommendations. Booking constraints remain authoritative."""
import hashlib
import json
import os
from datetime import datetime, timedelta
import threading
import time
from urllib.request import Request, urlopen
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from .auth import Strict, verified_user
from .database import connect
from . import live, returns
from .notifications import AMMAN

router = APIRouter(prefix='/api/ai', tags=['AI ride recommendations'])
MODEL = 'Qwen3-0.6B-Q4_K_M'
lock = threading.Lock()
cache = {}

class Recommendation(Strict):
    requestId: str | None = Field(default=None, max_length=120)
    example: bool = False
    priority: Literal['balanced','cheapest','fastest'] = 'balanced'
    maxWait: int = Field(default=90, ge=0, le=180, strict=True)
    budget: int = Field(default=10000, gt=0, le=100000, strict=True)


def examples():
    noon = (datetime.now(AMMAN) + timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0)
    return [
        dict(id=f'example-{slug}', mode=mode, pickup=(noon + timedelta(minutes=wait)).isoformat(),
             arrival=(noon + timedelta(minutes=wait + duration)).isoformat(), fare=fare,
             driverName=f'Sample captain {captain}', seatsAvailable=seats, waitMinutes=wait, distanceKm=distance)
        for slug, mode, wait, duration, fare, captain, seats, distance in [
            ('private', 'PRIVATE', 0, 27, 3200, 'A', 1, 11),
            ('shared-soon', 'SHARED', 15, 30, 2400, 'B', 2, 12),
            ('shared-later', 'SHARED', 60, 30, 2000, 'C', 1, 12),
        ]
    ]


def fallback(choices, priority):
    return sorted(range(len(choices)),key=lambda i: (choices[i]['fare'], choices[i]['waitMinutes']) if priority=='cheapest' else (choices[i]['arrival'],choices[i]['fare']) if priority=='fastest' else (choices[i]['fare']/1000 + choices[i]['waitMinutes']/20))


def infer(choices, priority):
    # Names, emails, coordinates, trip identifiers and student identities never enter the prompt.
    data=[{'index':i,'mode':o['mode'],'coins':o['fare']/1000,'wait_minutes':o['waitMinutes'],'arrival':o['arrival'][11:16]} for i,o in enumerate(choices)]
    endpoint=(os.getenv('CAMPUS_AI_URL') or 'http://127.0.0.1:18750/v1/chat/completions')
    model=(os.getenv('CAMPUS_AI_MODEL') or MODEL)
    guidance={'cheapest':'Rank by lowest numeric coins first, most expensive last. Use wait_minutes only to break equal-price ties.', 'fastest':'Rank by earliest arrival time first, latest arrival last. Use coins to break equal-arrival ties.', 'balanced':'Prefer a meaningful fare saving with a short wait. Avoid a long wait for only a small saving. Compare cost, wait and arrival.'}[priority]
    payload={'model':model,'temperature':0,'max_tokens':96,'messages':[{'role':'system','content':'You are a campus travel advisor. '+guidance+' Return ONLY a JSON array of every candidate index, best first. Do not invent candidates or explain. The index labels identify candidates; their original order has no meaning.'},{'role':'user','content':json.dumps({'priority':priority,'candidates':data})}]}
    fare_values = None
    if os.getenv('CAMPUS_AI_BINARY') and not os.getenv('CAMPUS_AI_URL'):
        item_schema = {'type': 'integer', 'minimum': 0, 'maximum': len(choices) - 1}
        output_length = len(choices)
        if priority == 'cheapest':
            # Let the small CPU model sort the actual amounts. Map the answer
            # back to ride IDs server-side and break equal fares by wait time.
            fare_values = list(dict.fromkeys(choice['fare'] for choice in choices))
            item_schema = {'enum': fare_values}
            output_length = len(fare_values)
            fares = ', '.join(str(fare) for fare in fare_values)
            payload['messages'] = [
                {'role': 'system', 'content': 'You sort numbers from smallest to largest. Return a JSON array containing the sorted numbers. Use each number once.'},
                {'role': 'user', 'content': f'Sort ascending: {fares}'},
            ]
        payload['chat_template_kwargs'] = {'enable_thinking': False}
        payload['response_format'] = {
            'type': 'json_schema',
            'json_schema': {'name': 'ride_ranking', 'schema': {
                'type': 'array', 'items': item_schema,
                'minItems': output_length, 'maxItems': output_length,
            }},
        }
    fingerprint=hashlib.sha256(json.dumps([endpoint,payload],sort_keys=True).encode()).hexdigest()
    if not lock.acquire(timeout=1):
        raise TimeoutError('Model busy')
    try:
        cached=cache.get(fingerprint)
        if cached and cached[0]>time.monotonic():return cached[1],True,model
        # One inference at a time on the small local model. Never hold the booking DB lock.
        request=Request(endpoint,data=json.dumps(payload).encode(),headers={'Content-Type':'application/json'})
        with urlopen(request,timeout=55) as response:
            result=json.loads(response.read(65536))
        if result.get('model',model) != model:
            raise ValueError('Unexpected model identity')
        content=result['choices'][0]['message']['content'].strip()
        if content.startswith('```'):
            content=content.split('\n',1)[1].rsplit('```',1)[0].strip()
        order=json.loads(content)
        if fare_values is not None:
            if order != sorted(fare_values):
                raise ValueError('Invalid fare ranking')
            order = [index for fare in order for index in sorted(
                (i for i, choice in enumerate(choices) if choice['fare'] == fare),
                key=lambda i: choices[i]['waitMinutes'],
            )]
        if not isinstance(order,list) or any(type(i) is not int for i in order) or sorted(order)!=list(range(len(choices))):
            raise ValueError('Invalid candidate ranking')
        if priority in ['cheapest','fastest']:
            costs=[(choices[i]['fare'],choices[i]['waitMinutes']) if priority=='cheapest' else (choices[i]['arrival'],choices[i]['fare']) for i in order]
            if costs != sorted(costs):
                raise ValueError('Ranking violates the requested priority')
        if len(cache)>=32:cache.pop(next(iter(cache)))
        cache[fingerprint]=(time.monotonic()+60,order)
        return order,False,model
    finally:
        lock.release()


def recommend_options(choices, body):
    eligible=[o for o in choices if o['fare']<=body.budget and o['waitMinutes']<=body.maxWait and o['seatsAvailable']>0][:8]
    if not eligible:
        return {'source':'none','model':None,'message':'No available ride meets both your budget and waiting limit. Adjust them to compare alternatives.','ranked':[],'cached':False}
    source, message, model, cached='ai','Ranked by a local language model. The facts below come from the booking system.',None,False
    try:
        order,cached,model=infer(eligible,body.priority)
    except Exception:
        source='rules'
        model=None
        message='Local AI is unavailable or returned an invalid ranking. Showing a basic comparison instead; this is not an AI recommendation.'
        order=fallback(eligible,body.priority)
    ranked=[]
    for index in order:
        option=eligible[index]
        facts=[f"{option['fare']/1000:.2f} coins", f"{option['waitMinutes']} min wait", f"Arrival {option['arrival'][11:16]}"]
        if option['fare']==min(o['fare'] for o in eligible):facts.append('Lowest cost within your limits')
        if option['arrival']==min(o['arrival'] for o in eligible):facts.append('Earliest arrival within your limits')
        ranked.append(dict(option,facts=facts))
    top=ranked[0]
    reason=(f"Suggested fare: {top['fare']/1000:.2f} coins, with a {top['waitMinutes']}-minute wait." if body.priority=='cheapest' else f"Arrives at {top['arrival'][11:16]}, with a {top['waitMinutes']}-minute wait and {top['fare']/1000:.2f} coins fare." if body.priority=='fastest' else f"The first suggestion costs {top['fare']/1000:.2f} coins and waits {top['waitMinutes']} minutes. Compare the cheaper or earlier alternatives below.")
    # Reasons are factual summaries, not unverified generated claims.
    return {'source':source,'model':model,'message':message,'summary':reason,'ranked':ranked,'cached':cached}


@router.post('/recommend')
def recommend(body: Recommendation, user=Depends(verified_user)):
    if user['role'] not in ['student','operations']:
        raise HTTPException(403,'Recommendations are for students and operations.')
    if body.example:
        if os.getenv('CAMPUS_MODE')!='prototype':raise HTTPException(404,'Example comparisons are prototype-only.')
        choices=examples()
        revision=None
    else:
        with connect(write=True) as conn:
            state=live.get_locked(conn)
            req=next((r for r in state['bookingRequests'] if r['id']==body.requestId and r['direction']=='Return' and (r['studentId']==user['id'] or user['role']=='operations')),None)
            if not req:raise HTTPException(404,'Return request not found.')
            if req['status'] not in ['scheduled','choices','waiting']:
                raise HTTPException(409,'This return already has an offer. Review it in Trips or change the finish time.')
            choices=returns.options(state,req,all_drivers=True)
            revision=req.get('revision',0)
            live.save(conn,state)
    result=recommend_options(choices,body)
    result.update(example=body.example,requestId=body.requestId,revision=revision,generatedAt=time.time(),notice='Advice only. Availability and fare are checked again when you reserve. Example comparisons cannot be booked.' if body.example else 'Advice only. Review the actual ride offer before reserving. Availability can change.')
    return result
