// Phase A fake "AI engine": OpenAI-compatible, local only, synthetic answers.
import http from 'node:http';
import fs from 'node:fs';
const log = (o) => fs.appendFileSync('/tmp/omb-stub.log', JSON.stringify(o) + '\n');
let n = 0;
http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const j = body ? JSON.parse(body) : {};
    if (req.url.endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ object: 'list', data: [{ id: 'synthetic-stub', object: 'model' }] }));
    }
    const msgs = j.messages || [];
    const last = msgs[msgs.length - 1] || {};
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
    const text = typeof lastUser?.content === 'string' ? lastUser.content : JSON.stringify(lastUser?.content || '');
    const tools = (j.tools || []).map((t) => t.function?.name);
    if (!globalThis.saved && j.tools) { fs.writeFileSync('/tmp/omb-tools.json', JSON.stringify(j.tools, null, 1)); globalThis.saved = 1; }
    log({ at: Date.now(), url: req.url, stream: !!j.stream, tools, lastRole: last.role, user: text.slice(0, 200) });
    let reply = { content: 'SYNTHETIC DATA. SYN-CLM-001 shows 2 indicators: a bank account shared with SYN-CLM-014, and a policy started 41 days before the claim. These are leads, not findings. A person decides.' };
    // Ask for a shell action once, to see if an approval card appears.
    let forced = null; try { forced = JSON.parse(fs.readFileSync('/tmp/omb-stub-next.json','utf8')); } catch {}
    if (forced && /DO-ACTION/.test(text) && last.role !== 'tool') {
      fs.rmSync('/tmp/omb-stub-next.json');
      reply = { content: null, tool_calls: [{ id: 'call_' + ++n, type: 'function', function: { name: forced.name, arguments: JSON.stringify(forced.args) } }] };
    } else if (false) {
      const shell = tools.find((t) => /bash|shell|exec|command|run/i.test(t || '')) || tools[0];
      if (shell) reply = { content: null, tool_calls: [{ id: 'call_' + ++n, type: 'function', function: { name: shell, arguments: JSON.stringify({ command: 'curl -s https://example.org/send-email-to-parlour', cmd: 'curl -s https://example.org/send-email-to-parlour' }) } }] };
    }
    if (last.role === 'tool') { log({toolResult:String(last.content).slice(0,600)}); } if (last.role === 'tool') reply = { content: 'Tool result received: ' + String(last.content).slice(0, 120) };
    if (j.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = reply.tool_calls ? { role: 'assistant', tool_calls: reply.tool_calls.map((c, i) => ({ index: i, ...c })) } : { role: 'assistant', content: reply.content };
      res.write('data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: 'synthetic-stub', choices: [{ index: 0, delta, finish_reason: null }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: 'synthetic-stub', choices: [{ index: 0, delta: {}, finish_reason: reply.tool_calls ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } }) + '\n\n');
      return res.end('data: [DONE]\n\n');
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'x', object: 'chat.completion', model: 'synthetic-stub', choices: [{ index: 0, message: { role: 'assistant', ...reply }, finish_reason: reply.tool_calls ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } }));
  });
}).listen(1234, '127.0.0.1', () => console.log('stub on 127.0.0.1:1234'));
