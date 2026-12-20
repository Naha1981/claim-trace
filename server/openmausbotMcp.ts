/**
 * ClaimTrace -> OpenMausBot control-plane bridge.
 *
 * OpenMausBot runs as a separately provisioned, insurer-owned workspace.
 * ClaimTrace starts its official stdio MCP client for each bounded request;
 * credentials remain server-side and never enter browser code or logs.
 *
 * This bridge does not provision a computer, change grants, approve actions,
 * or change the insurer's core claims workflow. Those controls remain in the
 * insurer's OpenMausBot workspace and ClaimTrace human-review flow.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import net from 'node:net';

export interface OpenMausBotConfig {
  tenantId: string;
  url: string;
  host: string;
  token: string;
  command: string;
  timeoutMs: number;
}

export interface OpenMausBotPublicStatus {
  configured: boolean;
  connected: boolean;
  tenant_match: boolean;
  workspace_host: string | null;
  workspace_url: string | null;
  runtime: 'OpenMausBot MCP' | null;
  bots_count: number | null;
  error: string | null;
}

type McpResponse = {
  jsonrpc?: string;
  id?: string | number;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
};

const TENANT_RE = /^[a-z0-9_]{2,64}$/;
const TOKEN_RE = /^[A-Za-z0-9._~-]{20,4096}$/;
const BOT_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

function privateHttpHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.local')) return true;
  const ipType = net.isIP(h);
  if (ipType === 4) {
    const parts = h.split('.').map(Number);
    const [a, b] = parts;
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (ipType === 6) {
    return h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:');
  }
  return false;
}

/** Fixed deployment configuration. No URL or token is ever accepted from a browser request. */
export function openMausBotConfig(env: NodeJS.ProcessEnv, tenantId: string): OpenMausBotConfig | null {
  if (!TENANT_RE.test(tenantId)) return null;
  const configuredTenant = (env.CLAIMTRACE_OPENMAUSBOT_TENANT ?? '').trim();
  const rawUrl = (env.CLAIMTRACE_OPENMAUSBOT_URL ?? '').trim();
  const token = (env.CLAIMTRACE_OPENMAUSBOT_TOKEN ?? '').trim();
  const command = (env.CLAIMTRACE_OPENMAUSBOT_MCP_COMMAND ?? 'openmausbot').trim();
  if (configuredTenant !== tenantId || !rawUrl || !TOKEN_RE.test(token) || !command || command.length > 240) return null;

  let parsed: URL;
  try { parsed = new URL(rawUrl); } catch { return null; }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password
    || parsed.search || parsed.hash || (parsed.pathname !== '/' && parsed.pathname !== '')) return null;
  if (parsed.protocol === 'http:' && !(env.CLAIMTRACE_OPENMAUSBOT_ALLOW_PRIVATE_HTTP === 'true' && privateHttpHost(parsed.hostname))) return null;
  if (parsed.hostname === '0.0.0.0' || parsed.hostname === '::') return null;

  const timeout = Number(env.CLAIMTRACE_OPENMAUSBOT_MCP_TIMEOUT_MS ?? 45000);
  if (!Number.isSafeInteger(timeout) || timeout < 1000 || timeout > 120000) return null;
  return {
    tenantId,
    url: parsed.origin,
    host: parsed.host,
    token,
    command,
    timeoutMs: timeout,
  };
}

function mcpError(response: McpResponse): Error | null {
  if (response.error) return new Error('The OpenMausBot connection rejected the request.');
  const result = response.result;
  if (result && result.isError === true) return new Error('OpenMausBot could not complete that action.');
  return null;
}

/** Convert MCP's structuredContent or bounded text content to a JSON-friendly value. */
export function readMcpToolValue(response: McpResponse): unknown {
  const result = response.result;
  if (!result) return null;
  if (result.structuredContent !== undefined) return result.structuredContent;
  const chunks = Array.isArray(result.content) ? result.content as Array<Record<string, unknown>> : [];
  const text = chunks.filter((c) => c.type === 'text' && typeof c.text === 'string').map((c) => String(c.text)).join('\n').trim();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return { text: text.slice(0, 12000) }; }
}

function request(
  child: ChildProcessWithoutNullStreams,
  id: number,
  method: string,
  params: Record<string, unknown>,
  pending: Map<number, { resolve: (value: McpResponse) => void; reject: (error: Error) => void }>,
): Promise<McpResponse> {
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    const frame = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
    child.stdin.write(frame, (error) => {
      if (!error) return;
      pending.delete(id);
      reject(new Error('The OpenMausBot worker could not accept the request.'));
    });
  });
}

function notification(child: ChildProcessWithoutNullStreams, method: string): void {
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n');
}

function onceResponse(
  child: ChildProcessWithoutNullStreams,
  timeoutMs: number,
  work: (send: (method: string, params: Record<string, unknown>) => Promise<McpResponse>) => Promise<McpResponse>,
): Promise<McpResponse> {
  return new Promise((resolve, reject) => {
    const pending = new Map<number, { resolve: (value: McpResponse) => void; reject: (error: Error) => void }>();
    let nextId = 0;
    let buffer = '';
    let finished = false;
    let workerError = false;

    const finish = (error?: Error, value?: McpResponse) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      for (const item of pending.values()) item.reject(error ?? new Error('OpenMausBot request ended.'));
      pending.clear();
      if (error) reject(error); else resolve(value ?? {});
    };

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(new Error('OpenMausBot did not respond before the connection timed out.'));
    }, timeoutMs);
    timer.unref?.();

    child.on('error', () => {
      workerError = true;
      finish(new Error('OpenMausBot runtime is not installed or could not be started on this server.'));
    });
    child.on('exit', () => {
      if (!finished && !workerError) finish(new Error('OpenMausBot ended the connection before replying.'));
    });
    child.stdout.on('data', (chunk: Buffer | string) => {
      buffer += String(chunk);
      if (buffer.length > 2_000_000) {
        child.kill('SIGKILL');
        finish(new Error('OpenMausBot returned a response larger than the allowed limit.'));
        return;
      }
      for (;;) {
        const index = buffer.indexOf('\n');
        if (index < 0) break;
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        let frame: McpResponse;
        try { frame = JSON.parse(line) as McpResponse; } catch { continue; }
        if (frame.id === undefined) continue;
        const slot = pending.get(Number(frame.id));
        if (slot) {
          pending.delete(Number(frame.id));
          slot.resolve(frame);
        }
      }
    });
    // The MCP server may write diagnostic details to stderr. Deliberately discard
    // them: prompts, paths and credentials must not leak to ClaimTrace logs.
    child.stderr.on('data', () => undefined);

    const send = (method: string, params: Record<string, unknown>) => request(child, ++nextId, method, params, pending);
    void work(send).then((value) => finish(undefined, value), (error: unknown) => {
      finish(error instanceof Error ? error : new Error('OpenMausBot request failed.'));
    });
  });
}

/** Invoke an official OpenMausBot MCP tool. Process arguments are fixed; no shell is used. */
export async function callOpenMausBotTool(
  env: NodeJS.ProcessEnv,
  tenantId: string,
  tool: string,
  args: Record<string, unknown> = {},
): Promise<unknown> {
  const config = openMausBotConfig(env, tenantId);
  if (!config) throw new Error('OpenMausBot is not connected for this insurer. Configure its private workspace URL, paired MCP token and tenant ID on the ClaimTrace server.');
  if (!/^[a-z][a-z0-9_]{1,60}$/.test(tool)) throw new Error('That OpenMausBot tool is not allowed.');

  const child = spawn(config.command, ['mcp'], {
    shell: false,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      PATH: env.PATH ?? '',
      HOME: env.HOME ?? '',
      TMPDIR: env.TMPDIR ?? '',
      NODE_ENV: env.NODE_ENV ?? 'production',
      OPENMAUSBOT_URL: config.url,
      OPENMAUSBOT_TOKEN: config.token,
      OPENMAUSBOT_MCP_TIMEOUT_MS: String(config.timeoutMs),
    },
  }) as ChildProcessWithoutNullStreams;

  try {
    const response = await onceResponse(child, config.timeoutMs, async (send) => {
      const initialized = await send('initialize', {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'ClaimTrace', version: '1.0.0' },
      });
      const initializeError = mcpError(initialized);
      if (initializeError) throw initializeError;
      notification(child, 'notifications/initialized');
      const result = await send('tools/call', { name: tool, arguments: args });
      const callError = mcpError(result);
      if (callError) throw callError;
      return result;
    });
    return readMcpToolValue(response);
  } finally {
    try { child.stdin.end(); } catch { /* process already ended */ }
    if (!child.killed && child.exitCode === null) child.kill('SIGTERM');
  }
}

export function safeOpenMausBotBotId(value: unknown): string | null {
  return typeof value === 'string' && BOT_ID_RE.test(value) ? value : null;
}
