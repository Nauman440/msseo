import { describe, expect, it } from 'vitest';
import type { AiPlan, AiPlanTask } from '../src/actions/ai-plan';
import { MONTH1_MIN, shapeMonthOne } from '../src/actions/plan-month1';
import type { ReportModel, ReportPage } from '../src/types';

const task = (id: string, o: Partial<AiPlanTask>): AiPlanTask => ({
  id, week: 2, title: id, why: 'w', urls: [], keywords: [], change: 'c', category: 'technical', doer: 'team', impact: 3, confidence: 3, effort: 2, priority: 4.5,
  depends_on: [], success_check: 's', check_after_days: 28, site_wide_item: 'none', page_group: 'none', area: '', issue_ids: [], recurring: false, ...o,
});
const url = (p: string) => `https://shop.test/${p}`;
const page = (p: string, o: Partial<ReportPage> = {}): ReportPage => ({ url: url(p), title: `${p} | Shop`, h1: p, words: 600, pageType: 'service', schemaTypes: [], links: [], ...o });

describe('month 1 (2026-11-30)', () => {
  // A small site: six pages, two of them thin, one policy page.
  const pages = [page('', { pageType: 'home' }), page('services/'), page('about/', { pageType: 'about', words: 120 }), page('pricing/', { words: 200 }), page('contact/', { pageType: 'contact' }), page('privacy/', { pageType: 'legal' })];
  const report = { pages, sitemap: { found: false }, issues: [{ ruleId: '2.3.3', status: 'warn', urls: [url('services/')] }] } as unknown as ReportModel;
  const month2 = [task('2.01', { title: 'Month 2 work', category: 'content', urls: [url('services/')] })];
  const make = () => ({
    months: [
      { month: 1, theme: '', goal: '', tasks: [
        task('1.01', { site_wide_item: 'meta_title', page_group: 'other', urls: pages.slice(0, 2).map((p) => p.url), category: 'on_page' }),
        task('1.02', { depends_on: ['1.01'] }),
        task('1.03', { title: 'Fix heading structure across the site', category: 'on_page' }),
      ] },
      { month: 2, theme: '', goal: '', tasks: month2 },
    ],
  } as unknown as AiPlan);

  it('builds more than 25 tasks from the crawl: per-page titles, sitemap, content, thin content and H2–H6 headings', () => {
    const plan = make();
    const notes: string[] = [];
    shapeMonthOne(plan, { pageMeta: pages.map((p, i) => ({ url: p.url, title: i === 1 ? 'keep' : `New title ${i}` })), pages: [], topUp: [], report }, notes);
    const m1 = plan.months[0]!.tasks;
    const titled = (re: RegExp) => m1.filter((t) => re.test(t.title));

    const titles = m1.filter((t) => t.site_wide_item === 'meta_title');
    expect(titles).toHaveLength(5); // the services page keeps its title
    expect(titles.every((t) => t.urls.length === 1)).toBe(true);
    expect(titled(/^Create the XML sitemap/)).toHaveLength(1);
    expect(titled(/^Submit the XML sitemap/)).toHaveLength(1);
    expect(titled(/^Expand the thin content/).map((t) => t.urls[0]).sort()).toEqual([url('about/'), url('pricing/')]);
    expect(titled(/^Optimise the content of/).map((t) => t.urls[0])).toEqual([url(''), url('services/')]);
    // Headings on every content page (not contact or privacy); the generic site-wide task is replaced.
    const headings = titled(/H2–H6/);
    expect(headings).toHaveLength(4);
    expect(headings.find((t) => t.urls[0] === url('services/'))!.issue_ids).toEqual(['2.3.3']);
    expect(m1.some((t) => t.title === 'Fix heading structure across the site')).toBe(false);
    expect(m1.some((t) => t.urls.some((u) => /privacy|contact/.test(u)) && t.site_wide_item === 'none')).toBe(false);

    expect(new Set(m1.map((t) => t.id)).size).toBe(m1.length);
    expect(m1.every((t) => /^1\.\d\d$/.test(t.id))).toBe(true);
    expect(m1.find((t) => t.title === '1.02')!.depends_on).toHaveLength(5);
    expect(plan.months[1]!.tasks).toEqual(month2);
    for (const t of m1) for (const f of [t.why, t.change]) expect(f.split(/\s+/).length, f).toBeLessThanOrEqual(25);
    expect(notes.join(' ')).toMatch(/Month 1 holds \d+ tasks/);
  });

  it('reaches more than 25 tasks on a site with enough pages', () => {
    const many = Array.from({ length: 12 }, (_, i) => page(`service-${i}/`, { words: i < 4 ? 150 : 700 }));
    const plan = make();
    shapeMonthOne(plan, { pageMeta: many.map((p) => ({ url: p.url, title: 'New' })), pages: [], topUp: [], report: { ...report, pages: many } as ReportModel }, []);
    expect(plan.months[0]!.tasks.length).toBeGreaterThanOrEqual(MONTH1_MIN);
  });
});
