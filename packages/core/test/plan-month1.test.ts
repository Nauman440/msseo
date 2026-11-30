import { describe, expect, it } from 'vitest';
import type { AiPlan, AiPlanTask } from '../src/actions/ai-plan';
import { MONTH1_MIN, shapeMonthOne } from '../src/actions/plan-month1';
import type { MappingWorkspace } from '../src/mapping/mapping';

const task = (id: string, o: Partial<AiPlanTask>): AiPlanTask => ({
  id, week: 2, title: id, why: 'w', urls: [], keywords: [], change: 'c', category: 'technical', doer: 'team', impact: 3, confidence: 3, effort: 2, priority: 4.5,
  depends_on: [], success_check: 's', check_after_days: 28, site_wide_item: 'none', page_group: 'none', area: '', issue_ids: [], recurring: false, ...o,
});
const url = (p: string) => `https://shop.test/${p}/`;

describe('month 1 (2026-11-30)', () => {
  it('has one meta title task per page, content optimisation, and more than 25 tasks, without touching other months', () => {
    const pages = Array.from({ length: 30 }, (_, i) => url(`p${i}`));
    const month2 = [task('2.01', { title: 'Month 2 work', category: 'content', urls: [url('p1')] })];
    const plan = {
      months: [
        { month: 1, theme: '', goal: '', tasks: [task('1.01', { site_wide_item: 'meta_title', page_group: 'other', urls: pages.slice(0, 5), category: 'on_page' }), task('1.02', { depends_on: ['1.01'] })] },
        { month: 2, theme: '', goal: '', tasks: month2 },
      ],
    } as unknown as AiPlan;
    const mapping = { rows: pages.slice(0, 8).map((u, i) => ({ url: u, action: 'optimise', priority: 20 - i, primaryKeyword: `dog chew ${i}`, secondaryKeywords: [], currentPosition: 8 })) } as unknown as MappingWorkspace;
    const notes: string[] = [];
    shapeMonthOne(plan, { pageMeta: pages.map((u, i) => ({ url: u, title: i === 0 ? 'keep' : `New title ${i}` })), pages: [], topUp: [], mapping }, notes);

    const m1 = plan.months[0]!.tasks;
    const titles = m1.filter((t) => t.site_wide_item === 'meta_title');
    expect(titles).toHaveLength(29); // p0 keeps its title
    expect(titles.every((t) => t.urls.length === 1)).toBe(true);
    expect(m1.filter((t) => t.category === 'content').length).toBeGreaterThanOrEqual(4);
    // p1 already has content work in month 2: not planned twice.
    expect(m1.some((t) => t.category === 'content' && t.urls.includes(url('p1')))).toBe(false);
    expect(m1.length).toBeGreaterThanOrEqual(MONTH1_MIN);
    expect(new Set(m1.map((t) => t.id)).size).toBe(m1.length);
    expect(m1.every((t) => /^1\.\d\d$/.test(t.id))).toBe(true);
    // The task that depended on the batch now depends on every page's task.
    const dep = m1.find((t) => t.title === '1.02')!;
    expect(dep.depends_on).toHaveLength(29);
    expect(plan.months[1]!.tasks).toEqual(month2);
  });
});
