import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

test.skip(
  process.env.CT_INTEL_FIXTURE !== "local-synthetic-only",
  "Explicit isolated synthetic OSINT fixture required; no arbitrary deployment.",
);

async function signIn(page: Page, request: APIRequestContext, base: string, email: string) {
  const signed = await (
    await request.post(base + "/api/auth/login", { data: { email, password: "local-intel-fixture-only" } })
  ).json();
  await page.addInitScript(
    (s) => localStorage.setItem("nahashield-auth-session", JSON.stringify(s)),
    { token: signed.access_token, userId: signed.user.user_id, email: signed.user.email, role: signed.user.role, expiresAt: Date.now() + 3600000 },
  );
  await page.goto(base + "/claim-intelligence");
  await page.getByRole("button", { name: "Open ClaimTrace Intelligence", exact: true }).click();
  return signed;
}

test("ClaimTrace Intelligence: automatic deceased record, four-eyes search, leads stay unverified, dossier export", async ({ browser, request }) => {
  const base = process.env.CT_URL!;
  expect(new URL(base).hostname).toBe("127.0.0.1");
  const maker = await browser.newPage();
  await signIn(maker, request, base, "maker@synthetic.invalid");
  // Automatic trigger: every claim is listed as deceased checks only
  await expect(maker.getByRole("navigation", { name: "Claims" }).getByText(/deceased checks only/).first()).toBeVisible();
  await expect(maker.getByRole("status")).toContainText("SpiderFoot 4.0 (pinned, reviewed modules only)");
  await expect(maker.getByRole("status")).toContainText("Social Analyzer 0.45 (AGPL-3.0, separate process)");
  await expect(maker.getByRole("status")).not.toContainText("Held");
  await maker.getByLabel("Purpose", { exact: true }).fill("SYNTHETIC verification of a registered funeral claim for UI test");
  await maker.getByRole("button", { name: "Record basis" }).click();
  await expect(maker.getByText(/recorded by SYN-INTEL-MAKER/)).toBeVisible();
  // Forbidden identifier refused with a clear message
  await maker.getByLabel("Identifier value").fill("8001015009088");
  await maker.getByLabel("Source document").fill("Synthetic claim form");
  await maker.getByRole("button", { name: "Add identifier" }).click();
  await expect(maker.getByRole("alert")).toContainText(/NEVER_SEARCHED/);
  await maker.getByLabel("Identifier value").fill("syn_deceased_ui");
  await maker.getByRole("button", { name: "Add identifier" }).click();
  await expect(maker.getByText(/username: syn_deceased_ui/)).toBeVisible();
  // Same person cannot approve
  await maker.getByRole("button", { name: "Approve search (second person)" }).click();
  await expect(maker.getByRole("alert")).toContainText("four-eyes");

  const checker = await browser.newPage();
  await signIn(checker, request, base, "checker@synthetic.invalid");
  await checker.getByRole("button", { name: "Approve search (second person)" }).click();
  await expect(checker.getByText(/approved by SYN-INTEL-CHECKER/)).toBeVisible();
  // One approval queues one search per tool that supports usernames
  await expect(checker.getByRole("button", { name: "Check results" })).toHaveCount(3);
  await checker.waitForTimeout(500);
  for (let n = 3; n > 0; n--) {
    await checker.getByRole("button", { name: "Check results" }).first().click();
    await expect(checker.getByRole("button", { name: "Check results" })).toHaveCount(n - 1);
  }
  await expect(checker.getByText(/Maigret · deceased · SUCCEEDED · 1 possible profiles of 150 sites checked/)).toBeVisible();
  await expect(checker.getByText(/Social Analyzer · deceased · SUCCEEDED · 1 possible profiles of 150 sites checked · 1 bot checks reported, not bypassed/)).toBeVisible();
  await expect(checker.getByText(/SpiderFoot · deceased · SUCCEEDED · 0 possible profiles · 1 could not be checked/)).toBeVisible();
  const evidence = checker.getByRole("region", { name: "Evidence items" });
  await expect(evidence).toContainText("synthetic-site.example.test/u/syn_deceased_ui");
  // Same URL from two tools is recorded once and noted as corroboration, still a lead
  await expect(evidence).toContainText("Identity footprint — possible profiles (1)");
  await expect(evidence).toContainText("Also found by: social-analyzer 0.45");
  await expect(evidence).toContainText("does not show the account belongs to the person");
  await expect(checker.getByRole("region", { name: "Assessment" })).toContainText("living-person check");

  // Death notice with a capture → cited conflict
  await checker.getByLabel("Claimed date of death", { exact: true }).fill("2026-03-14");
  await checker.getByRole("button", { name: "Save deceased facts" }).click();
  await checker.getByLabel("Notice URL").fill("https://notices.example.test/synthetic-1");
  await checker.getByLabel("Publisher").fill("Synthetic Gazette");
  await checker.getByLabel("Notice date of death").fill("2026-03-12");
  await checker.getByLabel("Name matches").selectOption("yes");
  await checker.getByLabel("Capture file").setInputFiles({ name: "notice.txt", mimeType: "text/plain", buffer: Buffer.from("SYNTHETIC notice") });
  await checker.getByRole("button", { name: "Capture notice" }).click();
  await expect(checker.getByRole("region", { name: "Assessment" })).toContainText("Synthetic Gazette states 2026-03-12; the claim states 2026-03-14");
  const dl = checker.waitForEvent("download");
  await checker.getByRole("button", { name: "Download investigation dossier (ZIP)" }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.zip$/);
  for (const width of [390, 1440]) {
    await checker.setViewportSize({ width, height: 1000 });
    expect(await checker.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});
