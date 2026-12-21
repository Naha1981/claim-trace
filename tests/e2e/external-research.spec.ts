import { test, expect } from "@playwright/test";
import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

test.skip(
  process.env.CT_RESEARCH_FIXTURE !== "local-synthetic-only",
  "Explicit isolated synthetic service fixture required; no arbitrary deployment.",
);
test("real ClaimTrace research UI requests async service, shows source-labelled evidence/duplicates and associates without adverse authority", async ({
  page,
  request,
}) => {
  const base = process.env.CT_URL!;
  expect(new URL(base).hostname).toBe("127.0.0.1");
  const signed = await (
    await request.post(base + "/api/auth/login", {
      data: {
        email: "research@synthetic.invalid",
        password: "local-research-fixture-only",
      },
    })
  ).json();
  await page.addInitScript(
    (s) => localStorage.setItem("nahashield-auth-session", JSON.stringify(s)),
    {
      token: signed.access_token,
      userId: signed.user.user_id,
      email: signed.user.email,
      role: signed.user.role,
      expiresAt: Date.now() + 3600000,
    },
  );
  await page.goto(base + "/external-research");
  await page
    .getByRole("button", { name: "Open research workspace", exact: true })
    .click();
  await page
    .getByLabel("Original public document URL")
    .fill("https://www.saflii.org/za/cases/SYNTHETIC.txt");
  await page
    .getByLabel("Local lawful purpose")
    .fill("Synthetic end-to-end source preservation and association exercise.");
  await page.locator(".fd-check input").check();
  await page
    .getByRole("button", { name: "Queue external research", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: /Research job/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Refresh job status", exact: true })
    .click();
  await expect(
    page.getByText("Primary publisher", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Download integrity-checked original" }),
  ).toBeEnabled();
  await page
    .getByText("Evidence document viewer — extracted text", { exact: true })
    .click();
  await expect(
    page.locator("pre").filter({ hasText: "SYNTHETIC RESEARCH DOCUMENT" }),
  ).toBeVisible();
  await page
    .getByLabel("Association reason")
    .fill(
      "Synthetic source is relevant for a human review exercise, not proof of identity.",
    );
  await page
    .getByRole("button", { name: "Associate as unverified external evidence" })
    .click();
  await expect(page.getByText(/ASSOCIATED_UNVERIFIED/)).toBeVisible();
  const pack = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download evidence pack" }).click();
  expect((await pack).suggestedFilename()).toMatch(/\.zip$/);
  await page
    .getByRole("button", { name: "Queue external research", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Refresh job status", exact: true })
    .click();
  await expect(page.getByText(/Duplicate bytes already indexed/)).toBeVisible();
  await page.getByLabel("Source organisation").selectOption("groundup");
  await page
    .getByLabel("Original public document URL")
    .fill("https://www.groundup.org.za/SYNTHETIC.txt");
  await page
    .getByRole("button", { name: "Queue external research", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Refresh job status", exact: true })
    .click();
  await expect(
    page.getByText("Secondary publisher", { exact: true }),
  ).toBeVisible();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
  }
  const response = await request.get(base + "/api/external-research/context", {
    headers: { authorization: "Bearer " + signed.access_token },
  });
  const context = await response.json();
  expect(context.independent_retrieval_proven).toBe(false);
  expect(
    context.library.every((r: any) => r.verification_status === "UNVERIFIED"),
  ).toBe(true);
});
