"""Reference check for server/textEmbedder.ts (evaluation only, not used by the server).

Encodes texts with the Hugging Face `tokenizers` library and Python onnxruntime on the same pinned
files, with the same mean pooling and L2 normalisation, and writes token ids and vectors as JSON
for comparison with the TypeScript embedder:

    python -m venv /tmp/pyv && /tmp/pyv/bin/pip install tokenizers==0.21.1 onnxruntime numpy
    /tmp/pyv/bin/python scripts/model-eval/minilm_parity.py texts.json reference.json
"""
import json
import sys

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

texts = json.load(open(sys.argv[1]))
tok = Tokenizer.from_file("models/minilm-l6-v2/tokenizer.json")
tok.no_padding()
sess = ort.InferenceSession("models/minilm-l6-v2/model.onnx")
out = []
for t in texts:
    e = tok.encode(t)
    ids = np.array([e.ids], dtype=np.int64)
    mask = np.array([e.attention_mask], dtype=np.int64)
    hidden = sess.run(None, {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)})[0]
    v = (hidden * mask[..., None]).sum(1) / mask.sum()
    v = v / np.linalg.norm(v)
    out.append({"ids": e.ids, "vec": v[0].tolist()})
json.dump(out, open(sys.argv[2], "w"))
print("wrote", len(out))
