"""Prepare frozen Qwen activations for all admissible local classroom prompts."""
import argparse
import json
from pathlib import Path
import urllib.request
import numpy as np
import gguf

args = argparse.ArgumentParser()
args.add_argument("weights", type=Path)
args.add_argument("--base", default="http://127.0.0.1:11499")
args.add_argument("--out", type=Path, default=Path("packages/shared/src/civilization/academy-data.json"))
a = args.parse_args()
http = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def post(route, content):
    data = json.dumps({"content": content, "add_special":False, "embd_normalize": -1}).encode()
    req = urllib.request.Request(a.base + route, data=data, headers={"Content-Type":"application/json"})
    with http.open(req, timeout=60) as response:
        return json.load(response)

words = ["减税","减役","减兵","开仓","开市","开渠","兴农","兴学","兴工","增兵","增粮","固守"]
starts = list(dict.fromkeys(w[0] for w in words))
vocabulary = list(dict.fromkeys("".join(words)))
ids = []
for char in vocabulary:
    tok = post("/tokenize", char)["tokens"]
    assert len(tok)==1, (char,tok)
    ids.extend(tok)
r=gguf.GGUFReader(a.weights)
head=next((t for t in r.tensors if t.name=="output.weight"),None)
if head is None:
    head=next(t for t in r.tensors if t.name=="token_embd.weight")
matrix=gguf.dequantize(head.data[ids],head.tensor_type)
assert matrix.shape==(len(ids),1536)
states=[]
base=[]
segments=[]
for mask in range(32):
    context="、".join(pair[bool(mask & (1<<i))] for i,pair in enumerate([
        ("余粮尚足","口粮短缺"),("边境安宁","边境遇袭"),("水源充足","旱情严重"),
        ("官仓充实","公仓见底"),("匠师稀少","工艺繁荣")]))
    segments.append(context)
    prompt="根据地方记录选出一项治国之策。备选："+"、".join(words)+"。地方记录："+context+"。建议："
    for prefix in ["",*starts]:
        token_ids=post("/tokenize",prompt)["tokens"]+([ids[vocabulary.index(prefix)]] if prefix else [])
        rows=post("/embeddings",token_ids)[0]["embedding"]
        vec=np.array(rows[-1],dtype=np.float32)
        assert len(rows)==len(token_ids) and vec.shape==(1536,) and np.linalg.norm(vec)>5
        states.append(vec)
        base.append(matrix @ vec)
    if mask%8==7:
        print(mask+1, "of 32 contexts", flush=True)

# A fixed rank-24 input subspace. Keep both the projected last hidden states and
# the language model's original logits. The game learns two small residual factors.
x=np.stack(states).astype(np.float64)
u,s,vt=np.linalg.svd(x,full_matrices=False)
features=u[:,:24]*np.sqrt(len(states)/24)
for i in range(24):
    if features[np.argmax(np.abs(features[:,i])),i]<0:
        features[:,i]*=-1
        vt[i]*=-1
payload={"model":"Qwen2.5-1.5B-Instruct","labels":words,"prefix":starts,"vocabulary":vocabulary,
         "ids":ids,"contexts":segments,"base":np.rint(np.stack(base)*10000).astype(int).tolist(),
         "features":np.rint(features*10000).astype(int).tolist()}
a.out.write_text(json.dumps(payload,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
print(a.out,"rows:",len(features),"coverage:",round(sum(s[:24]**2)/sum(s**2),5))
