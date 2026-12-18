import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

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
