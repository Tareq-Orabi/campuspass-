import json
import os
import unittest
from unittest.mock import patch, MagicMock
from . import ai_recommendations as ai
from . import test_prototype
from fastapi.testclient import TestClient
from .production import app

class AIRankingTests(unittest.TestCase):
 def setUp(self): ai.cache.clear()
 def test_valid_model_ranking_is_used(self):
  with patch.object(ai,'infer',return_value=([2,1,0],False,'local-model')):
   result=ai.recommend_options(ai.examples(),ai.Recommendation(priority='cheapest'))
  self.assertEqual(result['source'],'ai');self.assertEqual(result['ranked'][0]['fare'],2000)
 def test_constraints_are_applied_before_inference(self):
  with patch.object(ai,'infer',return_value=([0],False,'local-model')) as infer:
   result=ai.recommend_options(ai.examples(),ai.Recommendation(budget=2500,maxWait=20))
  self.assertEqual(len(infer.call_args.args[0]),1);self.assertEqual(result['ranked'][0]['id'],'example-shared-soon')
 def test_empty_candidates_do_not_call_model(self):
  with patch.object(ai,'infer') as infer:
   result=ai.recommend_options(ai.examples(),ai.Recommendation(budget=1000))
  infer.assert_not_called();self.assertEqual(result['source'],'none')
 def test_outage_is_clearly_not_ai(self):
  with patch.object(ai,'infer',side_effect=TimeoutError):
   result=ai.recommend_options(ai.examples(),ai.Recommendation(priority='fastest'))
  self.assertEqual(result['source'],'rules');self.assertEqual(result['ranked'][0]['id'],'example-private')
 def test_invented_or_duplicate_ids_rejected(self):
  for output in ['[0,0,1]','[9,1,2]','[true,1,2]','{"book":true}','[0,1]']:
   response=MagicMock();response.__enter__.return_value.read.return_value=json.dumps({'choices':[{'message':{'content':output}}]}).encode()
   with patch.object(ai,'urlopen',return_value=response):
    self.assertRaises(ValueError,ai.infer,ai.examples(),'balanced')
 def test_priority_violations_are_rejected(self):
  response=MagicMock();response.__enter__.return_value.read.return_value=b'{"choices":[{"message":{"content":"[0,1,2]"}}]}'
  with patch.object(ai,'urlopen',return_value=response):
   self.assertRaises(ValueError,ai.infer,ai.examples(),'cheapest')
 def test_wrong_model_identity_is_rejected(self):
  response=MagicMock();response.__enter__.return_value.read.return_value=b'{"model":"unexpected-model","choices":[{"message":{"content":"[0,1,2]"}}]}'
  with patch.object(ai,'urlopen',return_value=response):
   self.assertRaises(ValueError,ai.infer,ai.examples(),'fastest')
 def test_model_receives_no_identity_and_reuses_cache(self):
  response=MagicMock();response.__enter__.return_value.read.return_value=b'{"choices":[{"message":{"content":"[0,1,2]"}}]}'
  with patch.object(ai,'urlopen',return_value=response) as call:
   ai.infer(ai.examples(),'fastest');second=ai.infer(ai.examples(),'fastest')
  prompt=call.call_args.args[0].data.decode()
  self.assertNotIn('Sample captain',prompt);self.assertNotIn('example-private',prompt);self.assertTrue(second[1]);self.assertEqual(call.call_count,1)
 def test_bundled_model_gets_nested_json_schema(self):
  response=MagicMock();response.__enter__.return_value.read.return_value=b'{"choices":[{"message":{"content":"[1,0,2]"}}]}'
  with patch.dict(os.environ, {'CAMPUS_AI_BINARY':'/test/llama-server','CAMPUS_AI_URL':''}), patch.object(ai,'urlopen',return_value=response) as call:
   ai.infer(ai.examples(),'balanced')
  sent=json.loads(call.call_args.args[0].data)
  self.assertFalse(sent['chat_template_kwargs']['enable_thinking'])
  self.assertEqual(sent['response_format']['json_schema']['schema']['minItems'],3)
 def test_bundled_cheapest_ranks_fares_and_breaks_ties_by_wait(self):
  choices=ai.examples()
  choices.append(dict(choices[-1],waitMinutes=5))
  response=MagicMock();response.__enter__.return_value.read.return_value=b'{"choices":[{"message":{"content":"[2000,2400,3200]"}}]}'
  with patch.dict(os.environ, {'CAMPUS_AI_BINARY':'/test/llama-server','CAMPUS_AI_URL':''}), patch.object(ai,'urlopen',return_value=response) as call:
   order,_,_=ai.infer(choices,'cheapest')
  self.assertEqual(order,[3,2,1,0])
  sent=json.loads(call.call_args.args[0].data)
  self.assertEqual(sent['messages'][-1]['content'],'Sort ascending: 3200, 2400, 2000')

class AIEndpointTests(unittest.TestCase):
 setUp=test_prototype.PrototypeTests.setUp
 tearDown=test_prototype.PrototypeTests.tearDown
 def test_example_uses_real_model_path_but_cannot_book(self):
  client=TestClient(app,headers={'x-campus-workspace':'student'})
  before=client.get('/api/v3/state').json()
  with patch.object(ai,'infer',return_value=([1,0,2],False,'test-model')):
   result=client.post('/api/ai/recommend',json={'example':True}).json()
  after=client.get('/api/v3/state').json()
  self.assertEqual(result['source'],'ai');self.assertTrue(result['example'])
  self.assertEqual(before['runs'],after['runs']);self.assertEqual(before['ledger'],after['ledger'])
 def test_scope_and_validation(self):
  client=TestClient(app,headers={'x-campus-workspace':'student'})
  self.assertEqual(client.post('/api/ai/recommend',json={'requestId':'someone-else'}).status_code,404)
  self.assertEqual(client.post('/api/ai/recommend',json={'example':True,'maxWait':-1}).status_code,422)
  self.assertEqual(TestClient(app,headers={'x-campus-workspace':'driver'}).post('/api/ai/recommend',json={'example':True}).status_code,403)
 def test_available_returns_come_from_actual_booking_state(self):
  client=TestClient(app,headers={'x-campus-workspace':'student'})
  state=client.get('/api/v3/state').json();req=next(r for r in state['bookingRequests'] if r['direction']=='Return')
  with patch.object(ai,'infer',return_value=([0],False,'test-model')):
   response=client.post('/api/ai/recommend',json={'requestId':req['id']})
  self.assertEqual(response.status_code,200,response.text)
  self.assertFalse(response.json()['example']);self.assertEqual(response.json()['ranked'][0]['driverName'],'Ahmad Khalil')
