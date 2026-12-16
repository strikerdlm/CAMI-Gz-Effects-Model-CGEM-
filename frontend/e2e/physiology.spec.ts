import { expect, test } from '@playwright/test';
import turn from './fixtures/turn.json' with { type: 'json' };

test('engine changes invalidate old results and preserve the native request', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  if (!process.env.CGEM_LIVE_API) {
    await page.route('**/version', route => route.fulfill({
      json: { package_version: '0.2.0', cgem_binary_sha256: 'test' },
    }));
    await page.route(/\/(simulate-python|run-cgem)$/, route => {
      const { maneuver, mode } = route.request().postDataJSON();
      return route.fulfill({ json: {
        ...turn.physiology.result, maneuver,
        engine: mode === 'reference' ? 'cgem-1.1.0.1-python-v1'
          : mode === 'capped' ? 'physiology-research-v1' : undefined,
      } });
    });
  }
  await page.goto('/prediction');
  const picker = page.getByLabel('Physiology engine');
  for (const [mode, label] of [
    ['reference', 'cgem-1.1.0.1-python-v1'],
    ['capped', 'physiology-research-v1'],
    ['fortran', 'FAA Fortran · Reference'],
  ]) {
    await picker.selectOption(mode);
    await expect(page.getByText('Time to Greyout', { exact: true })).toHaveCount(0);
    const target = mode === 'fortran' ? '/run-cgem' : '/simulate-python';
    const request = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith(target));
    await page.getByRole('button', { name: /Run (Python simulation|Fortran CGEM)/ }).click();
    const body = (await request).postDataJSON();
    expect(body.mode).toBe(mode === 'fortran' ? undefined : mode);
    await expect(page.getByText(label, { exact: false })).toBeVisible();
    await expect(page.getByText('Time to Greyout', { exact: true })).toBeVisible();
  }
  expect(errors).toEqual([]);
});
