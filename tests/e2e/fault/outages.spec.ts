import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ADMIN_PASSWORD, ADMIN_USERNAME, API, createAccount, createPost, expect, login,
  test, uniqueSuffix, waitForSearchHit,
} from '../fixtures/api';
import { logInViaUi } from '../fixtures/ui';

// The runner resolves IDs only in the isolated project and owns the recovery trap.
// Stop after setting up any session that needs the dependency to be available.
function stop(service: string) {
  const id = process.env.FAULT_CONTAINER;
  if (!id || process.env.FAULT_SERVICE !== service) throw new Error('Use make fault-test');
  execFileSync('docker', ['stop', id]);
}

test('search offers Retry @elasticsearch', async ({ page, api }) => {
  const user = await createAccount(api, 'es');
  await logInViaUi(page, user.username, user.password);
  await page.goto('/search?q=learning');
  const alert = page.getByRole('alert').filter({ hasText: 'Search unavailable' });
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('button', { name: 'Retry' })).toBeEnabled();
});

test('outbox catches up after broker recovery @kafka', async ({ api }) => {
  test.setTimeout(240_000);
  const { token } = await createAccount(api, 'broker');
  const q = `broker${uniqueSuffix()}`;
  const post = await createPost(api, token, q);
  const id = process.env.FAULT_CONTAINER;
  if (!id || process.env.FAULT_SERVICE !== 'kafka') throw new Error('Use make fault-test');
  execFileSync('docker', ['start', id]);
  await expect.poll(() => execFileSync('docker', [
    'inspect', '-f', '{{.State.Health.Status}}', id,
  ], { encoding: 'utf8' }).trim(), { timeout: 150_000 }).toBe('healthy');
  const start = Date.now();
  await waitForSearchHit(api, { token, q, type: 'post', targetId: post.id, timeoutMs: 60_000 });
  const elapsed = Date.now() - start;
  console.log(`Post indexed ${elapsed} ms after broker health check`);
  expect(elapsed).toBeLessThanOrEqual(60_000);
});

test('AI outage retains the draft @ai', async ({ page, api }) => {
  const user = await createAccount(api, 'draft');
  await logInViaUi(page, user.username, user.password);
  await page.goto('/posts/new');
  const draft = `Keep my draft ${uniqueSuffix()}`;
  const input = page.getByLabel('Post text');
  await input.fill(draft);
  await page.getByRole('button', { name: 'Acknowledge' }).click();
  await page.getByLabel('Prompt').fill('Draft a short note about retrieval.');
  const submitted = page.waitForResponse(
    r => r.url() === `${API}/ai/requests` && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const response = await submitted;
  console.log('AI submission status:', response.status());
  await expect.soft(page.getByText('AI is unavailable. Your draft is kept.')).toBeVisible({
    timeout: 30_000,
  });
  await expect(input).toHaveValue(draft);
});

test('text posts work and upload reports a failure @minio', async ({ page, api }) => {
  const user = await createAccount(api, 'media');
  await logInViaUi(page, user.username, user.password);
  await page.goto('/posts/new');
  const body = `Text only ${uniqueSuffix()}`;
  await page.getByLabel('Post text').fill(body);
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page).toHaveURL(/\/posts\/[0-9a-f-]+$/);
  await expect(page.getByText(body)).toBeVisible();
  await page.goto('/posts/new');
  await page.getByRole('tab', { name: 'Images' }).click();
  const image = fileURLToPath(new URL('../fixtures/assets/sample.png', import.meta.url));
  // The MinIO client retries connection failures before returning 503.
  const upload = page.waitForResponse(
    r => r.url() === `${API}/media` && r.request().method() === 'POST',
    { timeout: 60_000 },
  );
  await page.getByLabel('Add image').setInputFiles(image);
  expect((await upload).status()).toBe(503);
  await expect(page.getByText('Upload failed', { exact: true })).toBeVisible();
});

test('valid refresh and sign-in fail closed @redis', async ({ api, page }) => {
  await login(api, ADMIN_USERNAME, ADMIN_PASSWORD);
  expect((await api.post(`${API}/auth/refresh`)).status()).toBe(200);
  stop('redis');
  const refresh = await api.post(`${API}/auth/refresh`);
  expect.soft(refresh.status()).toBe(503);
  expect.soft(await refresh.json()).toMatchObject({
    code: 'service_unavailable', detail: expect.stringMatching(/unavailable/i),
  });
  await page.goto('/login');
  await page.locator('#login-identifier').fill(ADMIN_USERNAME);
  await page.locator('#login-password').fill(ADMIN_PASSWORD);
  const response = page.waitForResponse(r => r.url() === `${API}/auth/login` && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Log in' }).click();
  expect((await response).status()).toBe(503);
  await expect(page.getByText('Sign-in unavailable')).toBeVisible();
});

test('database outage shows the unavailable page @postgres', async ({ page }) => {
  await logInViaUi(page, ADMIN_USERNAME, ADMIN_PASSWORD);
  stop('postgres');
  await page.goto('/articles');
  await expect(page.getByRole('heading', {
    name: /service (is )?(temporarily )?unavailable/i,
  })).toBeVisible();
});
