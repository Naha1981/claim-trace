"""Actual pinned Last30Days date-window engine; no credential/network imports."""
import hashlib
import importlib.util
import json
import pathlib
import sys
sys.dont_write_bytecode = True
root = pathlib.Path(__file__).resolve().parents[1] / 'vendor' / 'last30days'
pin = json.loads((root / 'UPSTREAM.json').read_text())
source = root / 'dates.py'
if hashlib.sha256(source.read_bytes()).hexdigest() != pin['source_sha256']['dates.py']:
    raise ValueError('Last30Days source drift')
spec = importlib.util.spec_from_file_location('reviewed_dates', source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
start, end = module.get_date_range(30, sys.argv[1])
print(json.dumps({'from_date': start, 'to_date': end, 'commit': pin['commit']}))
