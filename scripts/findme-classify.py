"""Run actual pinned FindME detection, with no upstream imports/CLI/network.
The server supplies a bounded real response from its fixed allowed platform.
This IPC script is not an HTTP endpoint and must not be exposed as a service.
"""
import ast
import hashlib
import json
import pathlib
import sys

root = pathlib.Path(__file__).resolve().parents[1] / 'vendor' / 'findme'
pin = json.loads((root / 'UPSTREAM.json').read_text())
for name in ['findme.py', 'data.json']:
    if hashlib.sha256((root / name).read_bytes()).hexdigest() != pin['source_sha256'][name]:
        raise ValueError('FindME source pin drift')
raw = sys.stdin.read(300000)
data = json.loads(raw)
if data['platform'] != 'GitHub':
    raise ValueError('Platform not approved')
platform = json.loads((root / 'data.json').read_text())['GitHub']
expected = platform['url'].format(data['username'])

class Response:
    status_code = data['status']
    text = data['body']

class Transport:
    @staticmethod
    def get(url, headers, timeout):
        if url != expected or timeout != 5:
            raise ValueError('Unexpected transport request')
        return Response()

tree = ast.parse((root / 'findme.py').read_text())
function = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'check_username')
code = compile(ast.Module(body=[function], type_ignores=[]), str(root / 'findme.py'), 'exec')
scope = {'requests': Transport}
exec(code, scope)
result = scope['check_username'](platform, data['username'])
print(json.dumps({'found': result is not None, 'source_url': result, 'method': 'actual pinned FindME check_username', 'commit': pin['commit']}))
