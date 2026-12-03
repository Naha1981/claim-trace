#!/usr/bin/env python3
"""OpenHands regression QA gate for ClaimTrace.

Runs the repo's own check (`npm test`) inside a QA copy of the repository,
driven by an OpenHands agent on the free Gemini tier. Prints a strict verdict:

  VERDICT: PASS  - the suite is green
  VERDICT: FAIL  - the agent names the failing file, test and assertion

Usage:
  python runner.py clean          # gate a clean tree
  python runner.py broken         # gate a tree with a change under test

Environment:
  GEMINI_API_KEY   free-tier Gemini API key (required; never commit it)
  QA_WORKSPACE     path of the QA copy to test (default /tmp/ct-qa)
  QA_MODEL         litellm model id (default gemini/gemini-flash-lite-latest)
  QA_CHECK         check command the agent must run (default "npm test")
"""
import json
import os
import sys
import time

os.environ['OPENHANDS_SUPPRESS_BANNER'] = '1'

from openhands.sdk import LLM, Agent, Conversation
from openhands.sdk.tool import Tool
from openhands.tools.terminal import TerminalTool
from openhands.tools.file_editor import FileEditorTool

state = sys.argv[1] if len(sys.argv) > 1 else 'clean'
workspace = os.environ.get('QA_WORKSPACE', '/tmp/ct-qa')
model = os.environ.get('QA_MODEL', 'gemini/gemini-flash-lite-latest')
check = os.environ.get('QA_CHECK', 'npm test')

key = os.environ.get('GEMINI_API_KEY')
if not key:
    # Instinct sandbox fallback: vault-copied key file (0600), never committed.
    fallback = '/home/sandbox/.vault/openmausbot-gemini-free-key-nahalabs-gmail-com-1fd053/password'
    if os.path.exists(fallback):
        key = open(fallback).read().strip()
if not key:
    sys.exit('GEMINI_API_KEY is not set and no sandbox vault fallback exists.')

llm = LLM(model=model, api_key=key, num_retries=2)
agent = Agent(llm=llm, tools=[
    # tmux is not available in the runner sandbox; force the subprocess terminal.
    Tool(name=TerminalTool.name, params={'terminal_type': 'subprocess'}),
    Tool(name=FileEditorTool.name),
])

logf = open(f'/tmp/ct-qa-{state}-events.jsonl', 'w')


def cb(event):
    try:
        d = event.model_dump(mode='json')
    except Exception:
        d = {'repr': repr(event)[:500]}
    d['_t'] = time.strftime('%H:%M:%S')
    logf.write(json.dumps(d)[:4000] + '\n')
    logf.flush()


conv = Conversation(agent=agent, workspace=workspace, callbacks=[cb])

TASK = (
    f"You are a regression QA gate for the ClaimTrace repository in the current workspace ({workspace}). "
    f"Run exactly this check with the terminal tool: {check}\n"
    "Rules: do not edit, create or delete any file; do not install anything; run the command once.\n"
    "If the command exits 0, your final answer must start with the exact line 'VERDICT: PASS' followed by the test totals line. "
    "If it exits nonzero, your final answer must start with the exact line 'VERDICT: FAIL' followed by the failing test file, "
    "the failing test name, and the assertion or error text. Nothing else after that."
)

conv.send_message(TASK)
conv.run()

final = ''
for ev in conv.state.events:
    kind = type(ev).__name__
    if kind == 'MessageEvent':
        src = getattr(ev, 'source', '')
        msg = getattr(ev, 'llm_message', None)
        if src == 'agent' and msg is not None:
            content = getattr(msg, 'content', [])
            text = ' '.join(getattr(c, 'text', '') for c in content if hasattr(c, 'text'))
            if text.strip():
                final = text
    elif kind in ('FinishAction', 'FinishEvent', 'AgentFinishAction'):
        msg = getattr(ev, 'message', None) or getattr(getattr(ev, 'action', None), 'message', None)
        if msg:
            final = str(msg)
if 'VERDICT' not in final:
    for line in open(f'/tmp/ct-qa-{state}-events.jsonl'):
        if 'VERDICT:' in line:
            s = line
            i = s.find('VERDICT:')
            final = s[i:i + 600]

print('=== FINAL AGENT MESSAGE ===')
print(final)
verdict = 'PASS' if 'VERDICT: PASS' in final else ('FAIL' if 'VERDICT: FAIL' in final else 'UNCLEAR')
print(f'=== RUNNER VERDICT [{state}]: {verdict} ===')
sys.exit(0 if verdict == 'PASS' else 1)
