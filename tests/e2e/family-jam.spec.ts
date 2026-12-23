import fs from 'node:fs';
import path from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'test-results', 'design-review');

function ensureScreenshotDir() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

test.describe('Family Jam E2E & Multi-Viewport Verification', () => {
  test.beforeAll(() => {
    ensureScreenshotDir();
  });

  test('Server resilience: returns 400 on malformed URL without crashing and healthy /healthz', async ({
    request,
  }) => {
    const badRes = await request.get('/%E0%A4%A');
    expect(badRes.status()).toBe(400);

    const health = await request.get('/healthz');
    expect(health.status()).toBe(200);
    const body = await health.json();
    expect(body.ok).toBe(true);
    expect(body.rooms).toBe(0);
  });

  test('iPad Landscape (1180x820): Family Jam, Songbook dense/empty & Escape, Learn Wait-for-Note, Practice, and Tuner', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1180, height: 820 },
      hasTouch: true,
    });
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.goto('/?room=IPAD1&e2e=1');
    await expect(page.getByTestId('family-jam-view')).toBeVisible();
    await expect(page.getByTestId('piano-keyboard')).toBeVisible();
    await expect(page.getByTestId('chord-card-guitar')).toBeVisible();
    await expect(page.getByTestId('chord-card-ukulele')).toBeVisible();
    await expect(page.getByTestId('lyrics-banner')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);

    // Touch piano key activates and triggers Sound Ready unlock
    const c4Key = page.getByTestId('piano-key-60');
    await c4Key.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch' });
    await expect(c4Key).toHaveAttribute('data-pressed', 'true');
    await c4Key.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch' });
    await expect(c4Key).toHaveAttribute('data-pressed', 'false');

    // Start Family Jam playback briefly and capture iPad screenshot
    await page.getByTestId('play-pause-btn').click();
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-ipad-1180x820-family-jam.png'),
      fullPage: false,
    });
    await page.getByTestId('play-pause-btn').click();

    // Open Band config and verify generic runtime-editable labels
    await page.getByTestId('configure-players-btn').click();
    await expect(page.getByTestId('band-config-panel')).toBeVisible();
    await page.getByTestId('configure-players-btn').click();

    // Dense Songbook state, Escape dismissal, and Empty Search state
    await page.getByTestId('open-songbook-btn').click();
    await expect(page.getByTestId('songbook-drawer')).toBeVisible();
    await expect(page.getByTestId('songbook-drawer')).toContainText('Selected');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('songbook-drawer')).toBeHidden();

    await page.getByTestId('open-songbook-btn').click();
    await expect(page.getByTestId('songbook-item-sunny-porch-jam')).toBeVisible();
    await expect(page.getByTestId('songbook-item-ode-to-joy')).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-ipad-1180x820-songbook-dense.png'),
      fullPage: false,
    });

    await page.getByTestId('songbook-search').fill('nonexistent-xyz-song');
    await expect(page.getByTestId('songbook-empty')).toBeVisible();
    await page.getByRole('button', { name: /Reset Songbook Filters/i }).click();
    await page.getByTestId('songbook-item-twinkle-little-star').click();
    await expect(page.getByTestId('songbook-drawer')).toBeHidden();

    // Learn Mode + Wait-for-Note step progression
    await page.getByTestId('nav-mode-learn').click();
    await expect(page.getByTestId('learn-view')).toBeVisible();
    await expect(page.getByTestId('learn-target-cue')).toContainText('C4');
    await expect(page.getByTestId('learn-step-counter')).toContainText('Step 1 /');
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-ipad-1180x820-learn-wait-for-note.png'),
      fullPage: false,
    });

    // Press C4 (MIDI 60) -> advances to Step 2
    await page.getByTestId('piano-key-60').dispatchEvent('pointerdown', { pointerId: 2 });
    await page.getByTestId('piano-key-60').dispatchEvent('pointerup', { pointerId: 2 });
    await expect(page.getByTestId('learn-step-counter')).toContainText('Step 2 /');

    // Practice Mode: tempo 50-125%, section loop, latency calibration, camera off by default
    await page.getByTestId('nav-mode-practice').click();
    await expect(page.getByTestId('practice-view')).toBeVisible();
    await page.getByRole('button', { name: '75%' }).click();
    await expect(page.getByTestId('practice-tempo-readout')).toContainText('75%');
    await page.getByTestId('latency-slider').fill('35');
    await expect(page.getByTestId('latency-offset-readout')).toContainText('+35 ms');
    await expect(page.locator('video')).toHaveCount(0);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '04-ipad-1180x820-practice.png'),
      fullPage: false,
    });

    // Tuner Mode: Guitar/Ukulele/Chromatic presets, synthetic pitch lock, mic-denied recovery card with Retry
    await page.getByTestId('nav-mode-tuner').click();
    await expect(page.getByTestId('tuner-view')).toBeVisible();
    await expect(page.getByTestId('tuner-string-E2')).toBeVisible();

    await page.evaluate(() => {
      const w = window as unknown as {
        __familyJamTest?: {
          injectPitch: (r: unknown) => void;
          setMicError: (s: string, m: string) => void;
        };
      };
      w.__familyJamTest?.injectPitch({
        frequency: 82.41,
        midi: 40,
        nearestMidi: 40,
        noteName: 'E2',
        cents: 0.1,
        clarity: 0.98,
        rms: 0.42,
        timestamp: Date.now(),
      });
    });
    await expect(page.getByTestId('tuner-note-readout')).toHaveText('E2');
    await expect(page.getByTestId('tuner-guidance')).toContainText('In Tune');
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '05-ipad-1180x820-tuner-intune.png'),
      fullPage: false,
    });

    await page.getByTestId('tuner-preset-ukulele').click();
    await expect(page.getByTestId('tuner-string-G4')).toBeVisible();
    await expect(page.getByTestId('tuner-string-A4')).toBeVisible();

    await page.evaluate(() => {
      const w = window as unknown as {
        __familyJamTest?: { setMicError: (s: string, m: string) => void };
      };
      w.__familyJamTest?.setMicError(
        'permission-denied',
        'Microphone permission was denied. In iPad Safari tap "AA" -> Website Settings -> Microphone -> Allow, then tap Retry.'
      );
    });
    await expect(page.getByTestId('tuner-mic-error')).toBeVisible();
    await expect(page.getByTestId('tuner-mic-retry')).toBeVisible();

    // Piano Health Check inside Tuner: measure flat keys and confirm needs-tuning verdict
    await page.getByTestId('tuner-preset-piano-check').click();
    await expect(page.getByTestId('piano-tuning-check')).toBeVisible();
    await expect(page.getByTestId('piano-check-active-key')).toContainText('A2');

    await page.evaluate(async () => {
      const w = window as unknown as {
        __familyJamTest?: { injectPitch: (r: unknown) => void };
      };
      const targets = [
        { midi: 45, freq: 110 * Math.pow(2, -22 / 1200) }, // A2 -22 cents
        { midi: 48, freq: 130.81 * Math.pow(2, -20 / 1200) }, // C3 -20 cents
        { midi: 53, freq: 174.61 * Math.pow(2, -19 / 1200) }, // F3 -19 cents
        { midi: 57, freq: 220 * Math.pow(2, -18 / 1200) }, // A3 -18 cents
      ];
      for (const t of targets) {
        for (let i = 0; i < 16; i++) {
          w.__familyJamTest?.injectPitch({
            frequency: t.freq,
            midi: t.midi - 0.2,
            nearestMidi: t.midi,
            noteName: 'Key',
            cents: -20,
            clarity: 0.97,
            rms: 0.4 * Math.exp(-i * 0.05),
            timestamp: Date.now() + i * 25 + t.midi * 1000,
          });
          await new Promise((r) => setTimeout(r, 12));
        }
      }
    });
    await expect(page.getByTestId('piano-health-headline')).toContainText('Preliminary (4/9 keys)');
    await expect(page.getByTestId('piano-health-headline')).toContainText('Schedule a piano tuner');
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '09-ipad-1180x820-piano-health-check.png'),
      fullPage: false,
    });

    // Lessons Studio: Student Turn markers, JSON Practice Plan Import, and 1-Tap Launch to Practice Mode
    await page.getByTestId('nav-mode-lessons').click();
    await expect(page.getByTestId('lessons-view')).toBeVisible();
    await page.getByTestId('lesson-marker-input').fill('Bars 1-4 smooth fingering');
    await page.getByTestId('lesson-stamp-marker-btn').click();
    await expect(page.getByTestId('lesson-markers-list')).toContainText('Bars 1-4 smooth fingering');

    await page.getByTestId('toggle-import-plan-btn').click();
    const samplePlan = JSON.stringify({
      version: 1,
      sessionDate: '2026-12-17',
      summary: 'Focused on phrasing and steady pulse.',
      students: [
        { id: 'student-1', label: 'Student 1' },
        { id: 'student-2', label: 'Student 2' },
      ],
      assignments: [
        {
          id: 'plan-1',
          studentId: 'student-1',
          pieceTitle: 'Minuet in C (Classical Study)',
          sectionLabel: 'Theme A (Bars 1–4)',
          coachingNotes: ['Keep left-hand bass gentle and steady', 'Count 1-2-3 out loud'],
          targetTempoPct: 80,
          songId: 'minuet-in-c',
          checklist: ['Play right hand alone 3x', 'Play both hands at 80%'],
        },
        {
          id: 'plan-2',
          studentId: 'student-2',
          pieceTitle: 'Twinkle, Twinkle, Little Star',
          sectionLabel: 'Star Theme A',
          coachingNotes: ['Use curved finger 5 on G4'],
          targetTempoPct: 75,
          songId: 'twinkle-little-star',
          checklist: ['Practice C-C-G-G-A-A-G slowly'],
        },
      ],
    });
    await page.getByTestId('plan-import-textarea').fill(samplePlan);
    await page.getByTestId('plan-import-submit-btn').click();
    await expect(page.getByTestId('plan-import-success')).toBeVisible();
    await expect(page.getByTestId('assignment-card-plan-1')).toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '10-ipad-1180x820-lessons-studio.png'),
      fullPage: false,
    });

    // Switch to Student 2 tab and verify their assignment
    await page.getByTestId('plan-tab-student-2').click();
    await expect(page.getByTestId('assignment-card-plan-2')).toBeVisible();

    // Launch Practice Mode straight from Student 2's assignment
    await page.getByTestId('practice-assignment-plan-2').click();
    await expect(page.getByTestId('practice-view')).toBeVisible();
    await expect(page.getByTestId('practice-lesson-banner')).toContainText('Use curved finger 5 on G4');
    await expect(page.getByTestId('practice-tempo-readout')).toContainText('75%');

    // Navigate back to Lessons and confirm stamped markers were preserved across mode switches
    await page.getByTestId('nav-mode-lessons').click();
    await expect(page.getByTestId('lesson-markers-list')).toContainText('Bars 1-4 smooth fingering');

    // Live Melody Finder & Practice Coach: clear prior Learn-mode notes explicitly, then play transposed Ode to Joy (D Major)
    await expect(page.getByTestId('coach-clear-btn')).toBeVisible();
    await page.getByTestId('coach-clear-btn').click();
    await expect(page.getByTestId('saved-sessions-empty')).toBeVisible();
    await page.evaluate(async () => {
      const w = window as unknown as { __familyJamTest?: { triggerMidiNote: (m: number) => void } };
      const transposedOdeToJoy = [66, 66, 67, 69, 69, 67, 66, 64];
      for (const midi of transposedOdeToJoy) {
        w.__familyJamTest?.triggerMidiNote(midi);
        await new Promise((r) => setTimeout(r, 45));
      }
    });
    await expect(page.getByTestId('coach-melody-match')).toContainText('Ode to Joy');
    await expect(page.getByTestId('coach-detected-key')).toContainText('Key: D Major');
    await expect(page.getByTestId('coach-next-notes')).toContainText('D4 → D4 → E4 → F#4');
    await page.getByTestId('coach-save-assignment-btn').click();
    await expect(page.getByTestId('coach-save-assignment-btn')).toContainText('Saved to');
    await expect(page.getByTestId('coach-save-assignment-btn')).toBeDisabled();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '11-ipad-1180x820-melody-coach.png'),
      fullPage: false,
    });

    // 1-Tap Open Guided Lesson jumps to Learn mode with Ode to Joy loaded
    await page.getByTestId('coach-open-song-btn').click();
    await expect(page.getByTestId('learn-view')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ode to Joy' })).toBeVisible();

    expect(consoleErrors).toEqual([]);
    await context.close();
  });

  test('Desktop Piano Monitor (1440x900) + Phone Remote Controller (390x844): Unpaired -> Paired WebSocket Sync & Kiosk Auto-Start', async ({
    browser,
  }) => {
    const roomCode = 'SYNC9';
    const desktopCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const phoneCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });

    const desktopPage = await desktopCtx.newPage();
    const phonePage = await phoneCtx.newPage();

    const errors: string[] = [];
    for (const p of [desktopPage, phonePage]) {
      p.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
      p.on('pageerror', (err) => errors.push(err.message));
    }

    // 1. Open phone controller FIRST -> must show Waiting for Display (never falsely Synced!)
    await phonePage.goto(`/controller?room=${roomCode}&e2e=1`);
    await expect(phonePage.getByTestId('controller-view')).toBeVisible();
    await expect(phonePage.getByTestId('mobile-mode-menu-btn')).toBeVisible();
    await expect(phonePage.getByTestId('controller-sync-status')).toContainText('Waiting for Display');
    const phoneOverflow = await phonePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(phoneOverflow).toBe(false);

    // 2. Desktop Family Jam full 1440x900 screenshot & live pairing
    await desktopPage.goto(`/?room=${roomCode}&e2e=1`);
    await expect(desktopPage.getByTestId('family-jam-view')).toBeVisible();
    const desktopOverflow = await desktopPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(desktopOverflow).toBe(false);
    await desktopPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '06-desktop-1440x900-family-jam.png'),
      fullPage: false,
    });

    // 3. Switch desktop to Kiosk mode (reclaims full header height)
    await desktopPage.getByTestId('nav-mode-kiosk').click();
    await expect(desktopPage.getByTestId('kiosk-view')).toBeVisible();
    await expect(desktopPage.getByTestId('exit-kiosk-btn')).toBeVisible();

    // Wait for WebSocket room peer handshake
    await expect(phonePage.getByTestId('controller-sync-status')).toContainText('Synced (2)');
    await expect(desktopPage.getByTestId('kiosk-room-badge')).toContainText('2 paired');

    // Phone controller picks Sunny Porch Jam & lowers tempo to 90%
    await phonePage.getByTestId('controller-song-sunny-porch-jam').click();
    await expect(desktopPage.getByRole('heading', { name: 'Sunny Porch Jam' })).toBeVisible();

    await phonePage.getByTestId('controller-tempo-down').click();
    await expect(phonePage.getByTestId('controller-tempo-value')).toContainText('90%');

    await desktopPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '07-desktop-1440x900-kiosk.png'),
      fullPage: false,
    });
    await phonePage.screenshot({
      path: path.join(SCREENSHOT_DIR, '08-mobile-390x844-controller.png'),
      fullPage: false,
    });

    // Verify Kiosk Auto-Start on First Note (MIDI note triggers playback automatically!)
    await expect(desktopPage.getByTestId('kiosk-play-btn')).toContainText('Start');
    await desktopPage.evaluate(() => {
      const w = window as unknown as { __familyJamTest?: { triggerMidiNote: (m: number) => void } };
      w.__familyJamTest?.triggerMidiNote(64);
    });
    await expect(desktopPage.getByTestId('kiosk-play-btn')).toContainText('Pause');

    // Controller can pause the Kiosk remotely
    await phonePage.getByTestId('controller-play-pause').click();
    await expect(desktopPage.getByTestId('kiosk-play-btn')).toContainText('Start');

    expect(errors).toEqual([]);
    await desktopCtx.close();
    await phoneCtx.close();
  });
});

test('Chime In follows a live WebSocket display with local parts and shared highlights', async ({ browser }) => {
  ensureScreenshotDir();
  const ipad = { width: 1180, height: 820 };
  const mobile = { width: 390, height: 844 };
  const desktop = { width: 1440, height: 900 };
  const lead = await browser.newPage({ viewport: ipad, hasTouch: true });
  const companion = await browser.newPage({ viewport: ipad, hasTouch: true });
  const errors: string[] = [];
  for (const page of [lead, companion]) {
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  }
  const checkLayout = async (page: typeof lead) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    expect(await page.locator('header').evaluate(header => header.clientHeight)).toBeLessThanOrEqual(64);
    expect(await page.locator('header button:visible, main [data-testid="chime-in-view"] :is(button,select):visible')
      .evaluateAll(elements => elements.filter(e => e.getBoundingClientRect().height < 44 || e.scrollWidth > e.clientWidth + 1)
        .map(e => e.textContent))).toEqual([]);
  };

  await lead.goto('/?room=CHIME4&e2e=1');
  await lead.getByTestId('open-songbook-btn').click();
  await lead.getByTestId('songbook-item-starlight-orbit').click();
  await lead.getByTestId('pair-room-btn').click();
  await lead.getByLabel('Chime-In 2nd Screen URL').selectOption('piano');
  await expect(lead.getByTestId('pair-companion-link')).toHaveAttribute('href', /chime-in\?room=CHIME4&instrument=piano$/);
  await lead.keyboard.press('Escape');
  await companion.goto('/chime-in?room=CHIME4&instrument=ukulele&e2e=1');
  const view = companion.getByTestId('chime-in-view');
  await expect(view.getByTestId('chime-sync')).toHaveText('Synced with Lead Screen (Room CHIME4)');
  await expect(view.getByRole('heading', { name: 'Starlight Orbit' })).toBeVisible();
  await expect(view.getByTestId('chord-now').getByRole('img', { name: 'ukulele chord diagram for F Major' })).toBeVisible();
  await expect(view.getByTestId('next-chord').getByRole('img', { name: /G Major/ })).toBeVisible();
  await checkLayout(lead);
  await checkLayout(companion);
  await companion.screenshot({ path: path.join(SCREENSHOT_DIR, '12-ipad-1180x820-chime-in-ukulele.png') });
  const before = await lead.evaluate(() => JSON.stringify(localStorage));
  await view.getByRole('button', { name: 'Guitar' }).click();
  await view.getByRole('button', { name: 'Standard' }).click();
  await expect(view.getByTestId('chord-now').getByRole('img', { name: /guitar chord diagram/ })).toBeVisible();
  await expect(view).toContainText('Gentle arpeggio');
  await expect(lead.getByTestId('chord-card-ukulele')).toBeVisible();
  await expect(lead.getByTestId('family-jam-view')).toContainText('Starlight Orbit');
  expect(await lead.evaluate(() => JSON.stringify(localStorage))).toEqual(before);
  await view.getByRole('button', { name: 'Ukulele' }).click();
  await view.getByRole('button', { name: 'Easy' }).click();
  await lead.getByTestId('play-pause-btn').click();
  await expect(view.getByTestId('beat-pulse').locator('[aria-current]')).toHaveText('2');
  await expect(view.getByTestId('chord-now').getByRole('img', { name: /G Major/ })).toBeVisible();
  await view.getByRole('button', { name: 'Pause lead song' }).click();
  await expect(view.getByRole('button', { name: 'Play lead song' })).toBeVisible();
  await lead.getByTestId('restart-btn').click();
  await expect(view.getByTestId('chord-now').getByRole('img', { name: /F Major/ })).toBeVisible();
  await companion.setViewportSize(desktop);
  await checkLayout(companion);
  await companion.setViewportSize(mobile);
  await checkLayout(companion);
  await lead.evaluate(() => {
    const w = window as unknown as { __familyJamTest: { triggerMidiNote: (m: number) => void } };
    [69, 76, 69, 76, 71, 76, 72, 76, 74, 76].forEach(midi => w.__familyJamTest.triggerMidiNote(midi));
  });
  await expect(view.getByTestId('detected-key')).toContainText('A Minor');
  for (const symbol of ['Am', 'F', 'C', 'G']) await expect(view.getByTestId('fit-chord-' + symbol)).toBeVisible();
  await view.getByTestId('fit-chord-F').click();
  await expect(lead.getByTestId('fit-chord-F')).toHaveAttribute('aria-pressed', 'true');
  await lead.getByTestId('fit-chord-C').click();
  await expect(view.getByTestId('fit-chord-C')).toHaveAttribute('aria-pressed', 'true');
  await expect(view.getByRole('img', { name: 'ukulele chord diagram for C Major' })).toBeVisible();
  await checkLayout(companion);
  await companion.screenshot({ path: path.join(SCREENSHOT_DIR, '13-mobile-390x844-chime-in-fitin.png'), fullPage: false });
  await lead.getByTestId('open-songbook-btn').click();
  await lead.getByTestId('songbook-item-when-the-saints').click();
  await expect(view.getByRole('heading', { name: 'When the Saints Go Marching In' })).toBeVisible();
  await expect(view.getByTestId('beat-pulse').locator('span')).toHaveCount(4);
  await view.getByRole('button', { name: 'Piano' }).click();
  await expect(view.getByTestId('chord-now')).toContainText('C · E · G');
  await view.getByRole('button', { name: 'Vocals' }).click();
  await expect(view.getByTestId('chord-now')).toContainText('Oh, when the saints');
  await checkLayout(companion);
  const remote = await browser.newPage({ viewport: mobile });
  await remote.goto('/controller?room=CHIME4&e2e=1');
  await expect(remote.getByTestId('controller-sync-status')).toContainText('Synced (3)');
  await lead.close();
  await expect(view.getByTestId('chime-sync')).toContainText('Waiting for Lead Screen');
  await expect(remote.getByTestId('controller-sync-status')).toContainText('Waiting for Display');
  await view.getByLabel('Quick key').selectOption('D Major');
  await expect(view.getByTestId('fit-chord-A7')).toBeVisible();
  await view.getByTestId('fit-chord-A7').click();
  await expect(view.getByTestId('chord-now')).toContainText('A7');
  expect(errors).toEqual([]);
  await remote.close();
  await companion.close();
});

test('Solo Preview works by keyboard without a room or microphone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/chime-in?instrument=guitar&e2e=1');
  await expect(page.getByTestId('chime-sync')).toContainText('Solo Preview');
  await page.getByLabel('Quick key').selectOption('G Major');
  const chord = page.getByTestId('fit-chord-Em');
  await chord.focus();
  await page.keyboard.press('Enter');
  await expect(chord).toBeFocused();
  await expect(chord).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('img', { name: 'guitar chord diagram for E Minor' })).toBeVisible();
  await page.getByRole('button', { name: 'Follow Lead Song' }).click();
  await expect(page.getByTestId('beat-pulse')).toBeVisible();
  await page.getByRole('button', { name: /Live Fit-In/ }).click();
  await expect(page.getByTestId('live-fit-in')).toBeVisible();
});

test('Practice log download includes only saved session summaries', async ({ page }) => {
  await page.goto('/lessons?e2e=1');
  await expect(page.getByTestId('saved-sessions-empty')).toBeVisible();
  const button = page.getByRole('button', { name: 'Export Practice Log JSON' });
  await expect(button).toHaveCount(0);
  const summary = { createdAt: '2026-01-02T12:00:00Z', durationSec: 75, detectedSongTitle: 'Starlight Orbit',
    studentLabel: 'Student 1', detectedKey: 'A Minor', noteCount: 30, coachingBullets: ['Count to three.'] };
  await page.evaluate(data => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('family-jam-sessions-v1');
    req.onsuccess = () => {
      const tx = req.result.transaction('sessions', 'readwrite');
      tx.objectStore('sessions').put({ ...data, id: 'test-session', markers: [], audioBlob: new Blob(['test']) });
      tx.oncomplete = () => { req.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), summary);
  await page.reload();
  const download = page.waitForEvent('download');
  await button.click();
  const file = await download;
  expect(JSON.parse(fs.readFileSync(await file.path(), 'utf8'))).toEqual({ version: 1, sessions: [summary] });
});

type TestBridge = { __familyJamTest: { triggerMidiNote: (midi: number) => void } };

async function playNotes(page: Page, notes: number[]) {
  for (const midi of notes) {
    await page.evaluate(m => (window as unknown as TestBridge).__familyJamTest.triggerMidiNote(m), midi);
    await page.waitForTimeout(60);
  }
}

test('Piano screen: Book records without starting a song, then Song, Loop and Jam by touch', async () => {
  ensureScreenshotDir();
  // A fake microphone lets the real recorder and on-device archive run headless.
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => {
    const w = window as unknown as { voices: number };
    const create = BaseAudioContext.prototype.createOscillator;
    w.voices = 0;
    BaseAudioContext.prototype.createOscillator = function () { w.voices++; return create.call(this); };
  });
  const voices = () => page.evaluate(() => (window as unknown as { voices: number }).voices);
  const port = Number(process.env.E2E_PORT || 4195);
  await page.goto(`http://127.0.0.1:${port}/kiosk?room=BOOK1&e2e=1`);
  const view = page.getByTestId('kiosk-view');
  const shot = (name: string) => page.screenshot({ path: path.join(SCREENSHOT_DIR, name) });

  // Opens in Book. Real notes leave the song exactly where it was.
  await expect(view).toHaveAttribute('data-station', 'book');
  await expect(page.getByTestId('station-book')).toHaveAttribute('aria-pressed', 'true');
  await playNotes(page, [60, 64, 67, 72]);
  await expect(page.getByTestId('book-stage')).toContainText('Play from your book');
  await expect(page.getByTestId('kiosk-play-btn')).toHaveCount(0);
  expect(await voices()).toBe(0);
  await page.getByTestId('station-song').tap();
  await expect(page.getByTestId('kiosk-play-btn')).toHaveText('Start');
  await expect(view).toContainText('Harmony 100%');
  await page.getByTestId('station-book').tap();

  // One tap to listen; playing starts the recording and the clip is saved.
  await page.getByTestId('book-record-btn').tap();
  await expect(page.getByTestId('book-stage')).toContainText('Ready when you are');
  await playNotes(page, [60, 64, 67]);
  await expect(page.getByTestId('book-stage')).toContainText('Recording your practice');
  await expect(page.getByTestId('book-rec-time')).toHaveText('00:02');
  await shot('14-ipad-1180x820-piano-book.png');
  await expect(page.getByTestId('book-record-btn')).toHaveText('Stop and save');
  await page.getByTestId('book-record-btn').tap();
  await expect(page.getByTestId('book-stage')).toContainText('Practice saved');
  await expect(page.getByTestId('book-problem')).toHaveCount(0);
  await expect(page.getByTestId('book-record-btn')).toHaveText('Stop listening');
  await page.getByTestId('book-record-btn').tap();
  await expect(page.getByTestId('book-record-btn')).toHaveText('Record my practice');

  // Loop is one tap from anywhere, and the song repeats inside the chosen part.
  await page.getByTestId('station-loop').tap();
  await expect(view).toHaveAttribute('data-station', 'song');
  const picker = page.getByTestId('station-loop-picker');
  await expect(picker).toBeVisible();
  await shot('15-ipad-1180x820-piano-loop-picker.png');
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(page.getByTestId('station-loop')).toBeFocused();
  await page.getByTestId('kiosk-songbook-btn').tap();
  await page.getByTestId('songbook-item-twinkle-little-star').tap();
  await expect(page.getByRole('heading', { name: 'Twinkle, Twinkle, Little Star' })).toBeVisible();
  await page.getByTestId('station-loop').tap();
  await picker.getByRole('button', { name: 'Star Theme B' }).tap();
  await expect(picker).toBeHidden();
  await expect(page.getByTestId('station-loop')).toContainText('Star Theme B');

  // In Song, the first note still starts the music. Leaving for Book or Jam stops it.
  await playNotes(page, [67]);
  await expect(page.getByTestId('kiosk-play-btn')).toHaveText('Pause');
  await shot('16-ipad-1180x820-piano-song.png');
  await page.getByTestId('station-jam').tap();
  await expect(page.getByTestId('jam-stage')).toBeVisible();
  await playNotes(page, [69, 76, 69, 76, 71, 76, 72, 76, 74, 76]);
  await expect(page.getByTestId('jam-key')).toHaveText('A Minor');
  expect(await voices()).toBeGreaterThan(0);
  await page.getByTestId('fit-chord-F').tap();
  await expect(page.getByTestId('fit-chord-F')).toHaveAttribute('aria-pressed', 'true');
  await shot('17-ipad-1180x820-piano-jam.png');
  await page.getByTestId('station-add-player').tap();
  await expect(page.getByTestId('pair-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('station-song').tap();
  await expect(page.getByTestId('kiosk-play-btn')).toHaveText('Start');

  // The saved practice reached the on-device archive.
  await page.getByTestId('exit-kiosk-btn').tap();
  await page.getByTestId('nav-mode-lessons').tap();
  await expect(page.getByRole('button', { name: 'Export Practice Log JSON' })).toBeVisible();
  expect(errors).toEqual([]);
  await browser.close();
});

test('Piano screen loops the chosen part and lets a remote player start a song from Book', async ({ browser }) => {
  const display = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const remote = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await display.goto('/kiosk?room=LOOP1&e2e=1');
  await remote.goto('/controller?room=LOOP1&e2e=1');
  await expect(remote.getByTestId('controller-sync-status')).toContainText('Synced (2)');

  // Playing the piano cannot start a song in Book, but a deliberate remote tap can.
  await playNotes(display, [60, 64, 67]);
  await expect(remote.getByTestId('controller-play-pause')).toContainText('Play');
  await remote.getByTestId('controller-play-pause').click();
  await expect(display.getByTestId('kiosk-view')).toHaveAttribute('data-station', 'song');
  await expect(display.getByTestId('kiosk-play-btn')).toHaveText('Pause');
  await display.getByTestId('station-book').click();
  await expect(remote.getByTestId('controller-play-pause')).toContainText('Play');

  // Star Theme A is 8 beats (5 s). Past that, the words must still be from Theme A.
  await remote.getByTestId('controller-song-twinkle-little-star').click();
  await expect(display.getByTestId('kiosk-view')).toHaveAttribute('data-station', 'song');
  await display.getByTestId('station-loop').click();
  await display.getByTestId('station-loop-picker').getByRole('button', { name: 'Star Theme A' }).click();
  await display.getByTestId('kiosk-play-btn').click();
  await display.waitForTimeout(6500);
  await expect(display.getByTestId('kiosk-play-btn')).toHaveText('Pause');
  await expect(display.getByTestId('kiosk-view')).toContainText(/Twinkle, twinkle|How I wonder/i);

  // Opening the piano screen mid-song keeps the song.
  await display.getByTestId('exit-kiosk-btn').click();
  await expect(display.getByTestId('play-pause-btn')).toContainText('Pause');
  await display.getByTestId('nav-mode-kiosk').click();
  await expect(display.getByTestId('kiosk-play-btn')).toHaveText('Pause');
  await display.close();
  await remote.close();
});

for (const [name, width, height] of [
  ['portable', 1920, 1080], ['desktop', 1440, 900], ['laptop', 1366, 768], ['ipad', 1180, 820], ['phone', 390, 844],
] as const) {
  test(`Piano screen controls stay reachable at ${name} ${width}x${height}`, async ({ page }) => {
    ensureScreenshotDir();
    await page.setViewportSize({ width, height });
    await page.goto('/kiosk?room=FIT01&e2e=1');
    // Wider text than any real font: a wrapped line must shrink the notes, not push the keys down.
    await page.addStyleTag({ content: '[data-testid="kiosk-view"] :is(h1,p){letter-spacing:.08em}' });
    const barTops: number[] = [];
    for (const station of ['book', 'song', 'jam']) {
      await page.getByTestId(`station-${station}`).click();
      const layout = await page.evaluate(() => {
        const bar = document.querySelector('[data-testid="station-bar"]')!;
        const buttons = [...bar.querySelectorAll('button')];
        const keys = document.querySelector('[data-testid="piano-keyboard"]')?.getBoundingClientRect();
        return {
          sideways: document.documentElement.scrollWidth - innerWidth,
          barTop: bar.getBoundingClientRect().top,
          barBottom: bar.getBoundingClientRect().bottom,
          spilled: [...document.querySelectorAll('[data-testid^="piano-key-"]')].flatMap(key =>
            [...key.querySelectorAll('span')].filter(label => label.offsetWidth > key.clientWidth + 1).map(label => label.textContent)),
          keysClear: !keys || keys.bottom <= bar.getBoundingClientRect().top,
          bad: buttons.filter(b => b.offsetHeight < 72 || b.scrollWidth > b.clientWidth + 1).map(b => b.textContent),
        };
      });
      expect(layout.sideways).toBe(0);
      expect(layout.barBottom).toBeLessThanOrEqual(height);
      expect(layout.bad).toEqual([]);
      expect(layout.keysClear).toBe(true);
      expect(layout.spilled).toEqual([]);
      barTops.push(layout.barTop);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `station-${name}-${station}.png`) });
    }
    expect(new Set(barTops).size).toBe(1);
  });
}

test('Piano screen Book explains a blocked microphone and still never starts a song', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'));
  });
  await page.goto('/kiosk?room=DENY1&e2e=1');
  await page.getByTestId('book-record-btn').click();
  await expect(page.getByTestId('global-mic-error')).toBeVisible();
  await expect(page.getByTestId('book-record-btn')).toHaveText('Record my practice');
  await playNotes(page, [60, 64, 67]);
  await expect(page.getByTestId('book-stage')).toContainText('Play from your book');
});
