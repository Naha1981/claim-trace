import { test, expect } from '@playwright/test';

test.describe('ClaimTrace default AI Agents workspace', () => {
  test('opens the real runtime control screen and never renders the practice browser', async ({ page }) => {
    await page.route('**/api/v1/agents/openmausbot/status', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        configured: false,
        connected: false,
        workspace_host: null,
        workspace_url: null,
        runtime: null,
        bots_count: null,
        setup: 'Install the official OpenMausBot MCP worker for this insurer.',
      }),
    }));

    await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('openmausbot-workspace')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('heading', { level: 1, name: 'AI Agents', exact: true })).toBeVisible();
    await expect(page.getByTestId('omb-not-configured')).toBeVisible();
    await expect(page.getByTestId('omb-connection-state')).toContainText('Not configured');
    await expect(page.getByTestId('browser-agent')).toHaveCount(0);
    await expect(page.getByTestId('assistant-panel')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Connected runtime' })).toBeVisible();
  });



  test('connects to the insurer runtime, creates a conversation, runs a task and reads its result', async ({ page }) => {
    const dispatched: Array<{ url: string; body: Record<string, unknown> }> = [];
    await page.route('**/api/v1/agents/openmausbot/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();

      if (url.pathname.endsWith('/status')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
          configured: true, connected: true, workspace_host: 'agents.insurer.example',
          workspace_url: 'https://agents.insurer.example', runtime: 'OpenMausBot MCP', bots_count: 1, tasks_enabled: true,
        }) });
      }
      if (url.pathname.endsWith('/bots') && method === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ bots: [{
          id: 'bot-1', name: 'Claims investigator', title: 'Senior claims investigator',
          activeTaskId: 'task-1', tasks: [{ taskId: 'task-1', title: 'Initial review', active: true, busy: false }],
        }] }) });
      }
      if (url.pathname.endsWith('/bots/bot-1/tasks') && method === 'POST') {
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({
          task: { taskId: 'task-new', title: 'New conversation', active: true, busy: false },
        }) });
      }
      if (url.pathname.endsWith('/bots/bot-1/messages') && method === 'GET') {
        const taskId = url.searchParams.get('task_id');
        const messages = taskId === 'task-new'
          ? [{ id: 'm1', role: 'assistant', text: 'New conversation ready.' }]
          : [{ id: 'm0', role: 'assistant', text: 'Initial review conversation.' }];
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: { taskId, messages } }) });
      }
      if (url.pathname.endsWith('/bots/bot-1/messages') && method === 'POST') {
        const body = request.postDataJSON() as Record<string, unknown>;
        dispatched.push({ url: url.pathname, body });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
          receipt: { taskId: String(body.task_id ?? 'task-new'), queued: false },
          note: 'Task dispatched to the insurer runtime.',
        }) });
      }
      if (url.pathname.endsWith('/bots/bot-1/wait')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
          result: { status: 'settled', state: 'completed', taskId: 'task-new' },
        }) });
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Unexpected route in test.' }) });
    });

    await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('omb-connection-state')).toContainText('Connected');
    await expect(page.getByTestId('omb-conversations')).toContainText('Initial review');
    await page.getByTestId('omb-new-conversation').click();
    await expect(page.getByTestId('omb-conversations')).toContainText('New conversation');
    await page.getByLabel('Give this bot a task').fill('Review the claim timeline and list evidence gaps.');
    await page.getByRole('button', { name: 'Run task' }).click();
    await expect(page.getByTestId('omb-run-state')).toContainText('completed');
    await expect(page.getByTestId('omb-notice')).toContainText('Task dispatched to the insurer runtime.');
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].body.task_id).toBe('task-new');
    expect(dispatched[0].body.start_run).toBe(true);
    await expect(page.getByTestId('omb-messages')).toContainText('New conversation ready.');
    await expect(page.getByTestId('browser-agent')).toHaveCount(0);
  });


  test('builds an insurer bot with a model selected from that insurer’s real model catalogue', async ({ page }) => {
    let createdPayload: Record<string, unknown> | null = null;
    await page.route('**/api/v1/agents/openmausbot/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      if (url.pathname.endsWith('/status')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
          configured: true,
          connected: true,
          workspace_host: 'agents.insurer.example',
          workspace_url: 'https://agents.insurer.example',
          runtime: 'OpenMausBot MCP',
          bots_count: 1,
          tasks_enabled: true,
          model_instances: [{
            instanceId: 'insurer-models',
            displayName: 'Insurer AI gateway',
            state: 'available',
            defaultModel: 'model-standard',
            effortLevels: ['low', 'medium', 'high'],
            models: [
              { id: 'model-standard', label: 'Standard model', effortLevels: ['low', 'medium'] },
              { id: 'model-reasoning', label: 'Reasoning model', effortLevels: ['medium', 'high'] },
            ],
          }],
        }) });
      }
      if (url.pathname.endsWith('/bots') && method === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ bots: [{
          id: 'bot-existing', name: 'Claims lead', title: 'Claims lead', tasks: [],
        }] }) });
      }
      if (url.pathname.endsWith('/bots') && method === 'POST') {
        createdPayload = request.postDataJSON() as Record<string, unknown>;
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({
          bot: { id: 'bot-new', name: createdPayload.name, title: createdPayload.title, tasks: [] },
        }) });
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Unexpected route in model builder test.' }) });
    });

    await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('omb-connection-state')).toContainText('Connected');
    await page.getByRole('button', { name: 'New bot' }).click();
    await page.getByLabel('Name').fill('Document evidence analyst');
    await page.getByLabel('Role title').fill('Funeral claims evidence analyst');
    await page.getByLabel('Instructions').fill('Compare received documents and report evidence gaps. Never decide claims.');
    await page.getByLabel('Model provider').selectOption('insurer-models');
    await page.getByLabel('Model').selectOption('model-reasoning');
    await page.getByLabel('Reasoning effort').selectOption('high');
    await page.getByRole('button', { name: 'Create bot' }).click();

    await expect(page.getByTestId('omb-notice')).toContainText('Bot created in the insurer-owned OpenMausBot runtime.');
    expect(createdPayload).toMatchObject({
      name: 'Document evidence analyst',
      title: 'Funeral claims evidence analyst',
      description: 'Compare received documents and report evidence gaps. Never decide claims.',
      instance_id: 'insurer-models',
      model: 'model-reasoning',
      effort: 'high',
    });
  });

  test('the deterministic ClaimTrace assistant remains available as a separate tool', async ({ page }) => {
    await page.goto('/ai-agents/assistant', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('assistant-panel')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('assistant-connected-runtime')).toBeVisible();
  });
});
