import { expect, test } from '@playwright/test';

/** Every page must render without errors or sideways scroll on desktop and mobile (§9.5). */
const ROUTES = [
  { path: '/', heading: /Get more HVAC calls from Google/i },
  { path: '/privacy', heading: 'Privacy Policy' },
  { path: '/free', heading: 'See what is holding your HVAC website back' },
  { path: '/terms', heading: 'Terms of Service' },
  { path: '/dashboard', heading: 'Dashboard' },
  { path: '/audits/demo', heading: 'summitairhvac.com' },
  { path: '/audits/demo?mode=expert', heading: 'summitairhvac.com' },
  { path: '/audits/new', heading: 'Audit a website' },
  { path: '/settings/general', heading: 'Audit settings' },
  { path: '/settings/customers', heading: 'Trials and plans' },
  { path: '/competitors/example.com', heading: 'example.com' },
  { path: '/competitors/example.com?view=listings', heading: 'example.com' },
  { path: '/competitors/example.com?view=where', heading: 'example.com' }, // old link: opens the searches
  { path: '/competitors/example.com?view=analysis', heading: 'example.com' },
  { path: '/keywords/example.com', heading: 'example.com' },
  { path: '/keywords/example.com?open=all', heading: 'example.com' },
  { path: '/keywords/example.com?open=inputs', heading: 'example.com' },
  { path: '/keywords/example.com?open=questions', heading: 'example.com' },
  { path: '/keywords/example.com?view=mapping', heading: 'example.com' },
  { path: '/action-plan/example.com', heading: 'example.com' },
  { path: '/backlinks/example.com', heading: 'example.com' },
  { path: '/local/example.com', heading: 'example.com' },
  { path: '/content/example.com', heading: 'example.com' },
  { path: '/ai-search/example.com', heading: 'example.com' },
  { path: '/tracking/example.com', heading: 'example.com' },
  { path: '/monitor/example.com', heading: 'example.com' },
  { path: '/monitor/example.com/report?month=2026-10', heading: 'October 2026' },
  { path: '/settings/account', heading: 'Your account' },
  { path: '/signup', heading: 'Choose your plan' },
  { path: '/signup/account?plan=growth', heading: "Let's get your HVAC company more calls" },
  { path: '/audits/demo/print', heading: 'Summit Air Heating & Cooling' },
  { path: '/dev/components', heading: 'Components' },
];

for (const route of ROUTES) {
  test(`renders ${route.path}`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));

    await page.goto(route.path, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: route.heading })).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);

    await testInfo.attach(`${testInfo.project.name}${route.path.replace(/[/?=]/g, '_')}.png`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  });
}

test('interactive elements meet the 40px minimum tap size', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'tap targets matter on touch devices');
  for (const path of ['/', '/dashboard', '/audits/demo', '/audits/new']) {
    await page.goto(path);
    const small = await page.$$eval('main button, main [role="button"], main input[type="submit"]', (els) =>
      els
        .filter((el) => (el as HTMLElement).offsetParent !== null)
        .map((el) => ({ text: el.textContent?.trim(), h: el.getBoundingClientRect().height }))
        .filter((b) => b.h < 40),
    );
    expect(small, `small buttons on ${path}`).toEqual([]);
  }
});
