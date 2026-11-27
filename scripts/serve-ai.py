"""Small CPU-only Qwen server for this prototype; listens on loopback only."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import ctypes
import os
from pathlib import Path
from llama_cpp import Llama, LlamaGrammar, llama_cpp

ROOT = Path(__file__).resolve().parents[1]
MODEL_PATH = Path(os.getenv('CAMPUS_AI_MODEL_PATH', str(ROOT/'.cache/campus-ai/Qwen3-0.6B-Q4_K_M.gguf')))
# The pinned high-level binding does not expose model_params.devices. An explicit
# empty device list is required: n_gpu_layers=0 alone still initializes Metal.
_cpu_devices=(ctypes.c_void_p*1)(None)
_default_params=llama_cpp.llama_model_default_params
def cpu_params():
    params=_default_params()
    params.devices=ctypes.cast(_cpu_devices,ctypes.c_void_p)
    return params
llama_cpp.llama_model_default_params=cpu_params
try:
    model = Llama(model_path=str(MODEL_PATH),n_ctx=2048,n_threads=min(6,os.cpu_count() or 2),n_gpu_layers=0,offload_kqv=False,op_offload=False,verbose=False)
finally:
    llama_cpp.llama_model_default_params=_default_params

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_GET(self):
        if self.path != '/health':return self.reply(404,{'error':'Not found'})
        self.reply(200,{'ready':True,'model':'Qwen3-0.6B-Q4_K_M','runtime':'llama.cpp CPU'})
    def reply(self,status,body):
        payload=json.dumps(body).encode()
        self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload)
    def do_POST(self):
        if self.path != '/v1/chat/completions':return self.reply(404,{'error':'Not found'})
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=16384:return self.reply(413,{'error':'Request too large'})
            body=json.loads(self.rfile.read(size))
            messages=body['messages']
            if len(messages)!=2 or any(not isinstance(m.get('content'),str) for m in messages):raise ValueError()
            comparison=json.loads(messages[1]['content'])
            candidates=comparison['candidates']
            priority=comparison.get('priority','balanced')
            count=len(candidates)
            if not 1<=count<=8:raise ValueError()
            if priority=='cheapest':
                instruction='Rank rides by cheapest fare first. Think briefly, then output a JSON array of indices.'
                details=' '.join(f"Ride index {c['index']}: {c['coins']:.2f} coins." for c in candidates)+' List all indices from cheapest to most expensive.'
            elif priority=='fastest':
                instruction='Rank rides by earliest arrival first. Think briefly, then output a JSON array of indices.'
                details=' '.join(f"Ride index {c['index']}: arrives at {c['arrival']}." for c in candidates)+' List all indices from earliest arrival to latest.'
            else:
                instruction='Recommend campus rides balancing cost and waiting time. Prefer short waits and affordable fares. Think briefly, then output a JSON array of all ride indices, best first.'
                details=' '.join(f"Ride index {c['index']}: {c['coins']:.2f} coins, wait {c['wait_minutes']} minutes." for c in candidates)
            messages=[{'role':'system','content':instruction},{'role':'user','content':details}]
            prompt=''.join('<|im_start|>'+m['role']+'\n'+m['content']+'<|im_end|>\n' for m in messages)+'<|im_start|>assistant\n'
            result=model.create_completion(prompt,max_tokens=480,temperature=0,seed=42,stop=['<|im_end|>'],echo=False)
            text=result['choices'][0]['text']
            if '</think>' not in text or result['choices'][0]['finish_reason']=='length':
                # Finish the bounded reasoning phase, then request a structured answer.
                # Internal reasoning is never returned to the API or recorded in logs.
                schema={'type':'array','items':{'type':'integer'},'minItems':count,'maxItems':count}
                result=model.create_completion(prompt+text+'\n</think>\n\n',max_tokens=96,temperature=0,seed=42,grammar=LlamaGrammar.from_json_schema(json.dumps(schema),verbose=False),stop=['<|im_end|>'],echo=False)
                text=result['choices'][0]['text']
            else:
                text=text.split('</think>')[-1].strip()
            self.reply(200,{'model':'Qwen3-0.6B-Q4_K_M','choices':[{'message':{'content':text}}], 'usage':result['usage']})
        except (KeyError,ValueError,TypeError):self.reply(400,{'error':'Invalid comparison request'})
        except (BrokenPipeError,ConnectionResetError):pass
        except Exception:self.reply(503,{'error':'Local inference failed'})

print('Campus local AI ready at http://127.0.0.1:18750',flush=True)
HTTPServer(('127.0.0.1',18750),Handler).serve_forever()
