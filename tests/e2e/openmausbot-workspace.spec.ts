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

  test('the deterministic ClaimTrace assistant remains available as a separate tool', async ({ page }) => {
    await page.goto('/ai-agents/assistant', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('assistant-panel')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('assistant-connected-runtime')).toBeVisible();
  });
});
