import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { PUZZLE_BANK } from '../../server/puzzles.mjs';

const normKey = (s: string) => s.replace(/\s+/g, ' ').trim();

const answerByContent = new Map<string, string>(
  PUZZLE_BANK.map((p) => [normKey(p.puzzle_content), p.correct_answer]),
);

async function loginAsAdmin(page: Page) {
  await page.goto('/admin/login');
  await expect(page.getByLabel(/email/i)).toHaveCount(0);
  await page.getByLabel(/^Password/i).fill('wrong-password');
  await page.getByRole('button', { name: /^Login$/i }).click();
  await expect(page.getByRole('alert')).toContainText(/Incorrect password/i);

  await page.getByLabel(/^Password/i).fill('Paelc@sakho2026');
  await page.getByRole('button', { name: /^Login$/i }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { name: /Organizer Dashboard/i })).toBeVisible();
}

async function createAndOpenRoom(
  page: Page,
  {
    name,
    code,
    timerSeconds = 20,
    points = 5,
  }: { name: string; code: string; timerSeconds?: number; points?: number },
) {
  await page.goto('/admin/rooms/create');
  await page.getByLabel(/Room Name/i).fill(name);
  await page.getByLabel(/Room Code/i).fill(code);
  await page.getByLabel(/Points \/ Puzzle/i).fill(String(points));
  await page.getByLabel(/Timer \(seconds\)/i).fill(String(timerSeconds));
  await page.getByRole('button', { name: /CREATE ROOM/i }).click();
  await expect(page).toHaveURL(/\/admin\/rooms\/.+/);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText(code).first()).toBeVisible();
}

async function joinParticipant(
  browser: Browser,
  { code, name, team }: { code: string; name: string; team: string },
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/join');
  await page.getByLabel(/Room Code/i).fill(code);
  await page.getByLabel(/Your Name/i).fill(name);
  await page.getByLabel(/Team Name/i).fill(team);
  await page.getByRole('button', { name: /ENTER EVENT ROOM/i }).click();
  await expect(page).toHaveURL(new RegExp(`/room/${code}$`));
  await expect(page.getByRole('heading', { name })).toBeVisible();
  return { context, page };
}

test.describe('BUZZR End-to-End Platform Verification', () => {
  test('protects admin routes, rejects invalid joins, and verifies full event flow across Host and 2 Participants', async ({
    browser,
  }) => {
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();

    // 2. Unauthenticated user cannot access host console or admin dashboard
    await adminPage.goto('/host/ANY99');
    await expect(adminPage).toHaveURL(/\/admin\/login/);
    await adminPage.goto('/admin');
    await expect(adminPage).toHaveURL(/\/admin\/login/);

    // 1. Admin logs in -> redirected cleanly to /admin
    await loginAsAdmin(adminPage);

    // 3 & 4. Create unique room E2E01
    const roomCode = `E2E${Date.now().toString().slice(-4)}`;
    await createAndOpenRoom(adminPage, { name: 'English Club Quiz E2E', code: roomCode });

    // 4. Duplicate room code rejected
    await adminPage.goto('/admin/rooms/create');
    await adminPage.getByLabel(/Room Name/i).fill('Duplicate Room');
    await adminPage.getByLabel(/Room Code/i).fill(roomCode);
    await adminPage.getByRole('button', { name: /CREATE ROOM/i }).click();
    await expect(adminPage.getByRole('alert')).toContainText(/already in use/i);

    // 5 & 6. Admin dashboard room actions + copy join link + closed room rejection
    await adminPage.goto('/admin');
    await expect(adminPage.getByText(roomCode)).toBeVisible();
    await adminPage.getByRole('button', { name: /Close Room/i }).first().click();

    const pTestCtx = await browser.newContext();
    const pTestPage = await pTestCtx.newPage();

    // 9. Invalid room code rejected
    await pTestPage.goto('/join');
    await pTestPage.getByLabel(/Room Code/i).fill('NOPE99');
    await pTestPage.getByLabel(/Your Name/i).fill('Test');
    await pTestPage.getByLabel(/Team Name/i).fill('Team X');
    await pTestPage.getByRole('button', { name: /ENTER EVENT ROOM/i }).click();
    await expect(pTestPage.getByRole('alert')).toContainText(/No event room matches code|could not find/i);

    // 10. Closed room cannot be joined
    await pTestPage.getByLabel(/Room Code/i).fill(roomCode);
    await pTestPage.getByRole('button', { name: /ENTER EVENT ROOM/i }).click();
    await expect(pTestPage.getByRole('alert')).toContainText(/closed/i);

    // 11. Empty name is rejected
    await pTestPage.getByLabel(/Your Name/i).fill('   ');
    await pTestPage.getByRole('button', { name: /ENTER EVENT ROOM/i }).click();
    await expect(pTestPage.getByText(/cannot be empty|Enter your name/i)).toBeVisible();
    await pTestCtx.close();

    // Re-open room
    await adminPage.getByRole('button', { name: /Open Room/i }).first().click();
    await expect(adminPage.getByText('open', { exact: true }).first()).toBeVisible();

    // Open Host Live Dashboard in Admin context
    await adminPage.goto(`/host/${roomCode}`);
    await expect(adminPage.getByText(/Round #1 Controls/i)).toBeVisible();

    // 8. Two participants join open room in separate browser contexts
    const pA = await joinParticipant(browser, {
      code: roomCode,
      name: 'Rahul',
      team: 'Team Alpha',
    });
    const pB = await joinParticipant(browser, {
      code: roomCode,
      name: 'Priya',
      team: 'Team Beta',
    });

    // 15. Cannot buzz while round is waiting/closed
    await expect(pA.page.getByTestId('buzz-button')).toBeDisabled();

    // Host sees participants live and opens buzzer
    await expect(adminPage.getByText('Rahul')).toBeVisible();
    await expect(adminPage.getByText('Priya')).toBeVisible();
    await adminPage.getByRole('button', { name: /OPEN BUZZER/i }).click();

    // 14. Both participants see buzzer enabled in realtime
    await expect(pA.page.getByTestId('buzz-button')).toBeEnabled();
    await expect(pB.page.getByTestId('buzz-button')).toBeEnabled();

    // 17, 18, 20. Participant A buzzes and submits wrong answer
    await pA.page.getByTestId('buzz-button').click();
    await expect(pA.page.getByTestId('puzzle-screen')).toBeVisible();
    await expect(pA.page.getByTestId('puzzle-timer')).toBeVisible();
    await pA.page.getByLabel(/Your Answer/i).fill('definitely wrong xyz');
    await pA.page.getByRole('button', { name: /SUBMIT ANSWER/i }).click();
    await expect(pA.page.getByTestId('attempt-outcome')).toContainText(/NOT QUITE!/i);
    await expect(pA.page.getByTestId('participant-points')).toHaveText('0');

    // 30. Host resets round (confirmation dialog) -> clears active queue, preserves history
    await adminPage.getByRole('button', { name: /RESET ROUND/i }).click();
    await adminPage.getByTestId('confirm-dialog-submit').click();
    await expect(pA.page.getByTestId('buzz-button')).toBeDisabled();

    // Host opens buzzer again on Round #1
    await adminPage.getByRole('button', { name: /OPEN BUZZER/i }).click();
    await expect(pA.page.getByTestId('buzz-button')).toBeEnabled();
    await expect(pB.page.getByTestId('buzz-button')).toBeEnabled();

    // 19, 22, 23, 25, 26, 27. Both buzz and solve; A finishes #1, B finishes #2
    await pA.page.getByTestId('buzz-button').click();
    await pB.page.getByTestId('buzz-button').click();

    const pAContent = normKey(await pA.page.getByTestId('puzzle-content').innerText());
    const pBContent = normKey(await pB.page.getByTestId('puzzle-content').innerText());
    const pAAnswer = answerByContent.get(pAContent);
    const pBAnswer = answerByContent.get(pBContent);
    expect(pAAnswer).toBeTruthy();
    expect(pBAnswer).toBeTruthy();

    await pA.page.getByLabel(/Your Answer/i).fill(pAAnswer!);
    await pA.page.getByRole('button', { name: /SUBMIT ANSWER/i }).click();
    await expect(pA.page.getByTestId('attempt-outcome')).toContainText(/CORRECT!/i);
    await expect(pA.page.getByTestId('queue-position-badge')).toHaveText('#1');
    await expect(pA.page.getByTestId('participant-points')).toHaveText('5');

    // 12 & 23. Refreshing Participant A preserves session & points without duplicating
    await pA.page.reload();
    await expect(pA.page.getByTestId('participant-points')).toHaveText('5');
    await expect(pA.page.getByTestId('queue-position-badge')).toHaveText('#1');

    // Participant B submits -> gets #2
    await pB.page.getByLabel(/Your Answer/i).fill(pBAnswer!);
    await pB.page.getByRole('button', { name: /SUBMIT ANSWER/i }).click();
    await expect(pB.page.getByTestId('queue-position-badge')).toHaveText('#2');
    await expect(pB.page.getByTestId('participant-points')).toHaveText('5');

    // Host sees #1 Rahul in CURRENT PRIORITY and #2 Priya in NEXT IN QUEUE
    await expect(adminPage.getByTestId('priority-participant-name')).toHaveText('Rahul');
    await expect(adminPage.getByTestId('next-in-queue-panel')).toContainText('Priya');

    // 28. Marking #1 incorrect advances priority to #2 Priya
    await adminPage.getByRole('button', { name: /MARK INCORRECT/i }).click();
    await expect(adminPage.getByTestId('priority-participant-name')).toHaveText('Priya');

    // 29. Marking #1 (now Priya) correct completes round
    await adminPage.getByRole('button', { name: /MARK CORRECT/i }).click();
    await expect(adminPage.getByText(/Round Completed!/i)).toBeVisible();

    // 31. Next round works cleanly
    await adminPage.getByRole('button', { name: /NEXT ROUND/i }).click();
    await expect(adminPage.getByText(/Round #2 Controls/i)).toBeVisible();

    // 32-36. Network offline & reconnection behavior on Participant A
    await adminPage.getByRole('button', { name: /OPEN BUZZER/i }).click();
    await expect(pA.page.getByTestId('buzz-button')).toBeEnabled();

    await pA.context.setOffline(true);
    // Attempting to buzz while offline must show explicit offline state and never fake success
    await pA.page.getByTestId('buzz-button').click();
    await expect(pA.page.getByText('Offline', { exact: true })).toBeVisible();
    await expect(pA.page.getByTestId('puzzle-screen')).toHaveCount(0);

    await pA.context.setOffline(false);
    await expect(pA.page.getByText('Connected', { exact: true })).toBeVisible();
    await expect(pA.page.getByTestId('buzz-button')).toBeEnabled();

    // Buzz while online, go offline before submitting -> no fake success, reconnect & submit once
    await pA.page.getByTestId('buzz-button').click();
    const pAContentR2 = normKey(await pA.page.getByTestId('puzzle-content').innerText());
    const pAAnswerR2 = answerByContent.get(pAContentR2)!;
    await pA.page.getByLabel(/Your Answer/i).fill(pAAnswerR2);

    await pA.context.setOffline(true);
    await pA.page.getByRole('button', { name: /SUBMIT ANSWER/i }).click();
    await expect(pA.page.getByText('Offline', { exact: true })).toBeVisible();
    await expect(pA.page.getByTestId('attempt-outcome')).toHaveCount(0);

    await pA.context.setOffline(false);
    await expect(pA.page.getByText('Connected', { exact: true })).toBeVisible();
    await expect(pA.page.getByRole('button', { name: /SUBMIT ANSWER/i })).toBeEnabled();
    await pA.page.getByRole('button', { name: /SUBMIT ANSWER/i }).click();
    await expect(pA.page.getByTestId('attempt-outcome')).toContainText(/CORRECT!/i);
    await expect(pA.page.getByTestId('participant-points')).toHaveText('10');

    // Clean up room & contexts
    await pA.context.close();
    await pB.context.close();
    await adminContext.close();
  });

  test('enforces puzzle expiration timeout and runs Event-Day Test Mode & Health Check', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await loginAsAdmin(adminPage);

    // 21. Short 5s timer timeout test
    const fastCode = `TM${Date.now().toString().slice(-4)}`;
    await createAndOpenRoom(adminPage, {
      name: 'Timeout Check Room',
      code: fastCode,
      timerSeconds: 5,
    });
    await adminPage.goto(`/host/${fastCode}`);
    await adminPage.getByRole('button', { name: /OPEN BUZZER/i }).click();

    const pC = await joinParticipant(browser, {
      code: fastCode,
      name: 'Meera',
      team: 'Team Delta',
    });

    await pC.page.getByTestId('buzz-button').click();
    await expect(pC.page.getByTestId('puzzle-screen')).toBeVisible();

    // Wait for 5s countdown to expire naturally
    await expect(pC.page.getByTestId('attempt-outcome')).toContainText(/TIME'S UP!/i, {
      timeout: 10_000,
    });
    await pC.page.getByRole('button', { name: /Return to Waiting Screen/i }).click();
    await expect(pC.page.getByText(/Waiting for Next Round/i)).toBeVisible();

    // Event-Day Test Mode & Health Check
    await adminPage.goto('/admin');
    await adminPage.getByRole('button', { name: /Setup \/ Reset Test Data/i }).click();
    await expect(adminPage.getByText('TESTBUZZ')).toBeVisible();

    await adminPage.getByRole('button', { name: /Run System Health Check/i }).click();
    await expect(adminPage.getByText(/All Checks Passed/i)).toBeVisible();

    // Logout button ends admin session and blocks /admin access
    await adminPage.getByRole('button', { name: /Logout/i }).click();
    await expect(adminPage).toHaveURL(/\/admin\/login/);
    await adminPage.goto('/admin');
    await expect(adminPage).toHaveURL(/\/admin\/login/);

    await pC.context.close();
    await adminCtx.close();
  });

  test('renders cleanly on mobile viewport (375x812) with zero horizontal overflow', async ({
    browser,
  }) => {
    const mobileCtx = await browser.newContext({
      viewport: { width: 375, height: 812 },
    });
    const page = await mobileCtx.newPage();

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'BUZZR' })).toBeVisible();
    const homeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(homeOverflow).toBe(false);

    await page.goto('/join');
    await expect(page.getByRole('heading', { name: /Join an Event Room/i })).toBeVisible();
    const joinOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(joinOverflow).toBe(false);

    await mobileCtx.close();
  });
});
