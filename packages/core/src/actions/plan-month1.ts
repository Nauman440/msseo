import type { MappingWorkspace } from '../mapping/mapping';
import type { AiPlan, AiPlanTask } from './ai-plan';
import type { CleanupPage } from './cleanup';
import { sameWork } from './plan-dedupe';
import { isKeep, normPlanUrl } from './plan-prompt';
import type { TopUpCandidate } from './plan-topup';

/**
 * Month 1 of the plan (2026-11-30, user request; the other months are left as they are):
 * - one "New meta title" task per page instead of one batch per page group;
 * - content optimisation of existing pages already in Month 1;
 * - more than 25 tasks (`MONTH1_MIN`), topped up from findings only, never filler.
 */
export const MONTH1_MIN = 26;
/** Content optimisation tasks Month 1 aims for (when there are pages to optimise). */
export const MONTH1_CONTENT = 4;

const priorityOf = (i: number, c: number, e: number) => Math.round(((i * c) / Math.max(1, e)) * 10) / 10;
const pathOf = (u: string) => {
  try {
    return new URL(u).pathname;
  } catch {
    return u;
  }
};

type Ctx = {
  pageMeta: { url: string; title: string }[];
  pages: CleanupPage[];
  topUp: TopUpCandidate[];
  mapping?: MappingWorkspace | null;
};

/** One meta title task per page: replaces Month 1's meta title batches (in place). */
function splitMetaTitles(tasks: AiPlanTask[], ctx: Ctx, rename: Map<string, string[]>, notes: string[]): void {
  const batches = tasks.filter((t) => t.site_wide_item === 'meta_title');
  if (!batches.length) return;
  // Pages with a new title drafted, plus pages that need one and have no row; a good current title is kept.
  const keep = new Set(ctx.pageMeta.filter((r) => isKeep(r.title)).map((r) => normPlanUrl(r.url)));
  const urls = new Map<string, string>();
  for (const r of ctx.pageMeta) if (!isKeep(r.title)) urls.set(normPlanUrl(r.url), r.url);
  for (const p of ctx.pages) if (p.needs.includes('meta_title') && !keep.has(normPlanUrl(p.url)) && !urls.has(normPlanUrl(p.url))) urls.set(normPlanUrl(p.url), p.url);
  for (const b of batches) for (const u of b.urls) if (!keep.has(normPlanUrl(u)) && !urls.has(normPlanUrl(u))) urls.set(normPlanUrl(u), u);

  const groupOf = new Map(ctx.pages.map((p) => [normPlanUrl(p.url), p.group]));
  const at = tasks.indexOf(batches[0]!);
  for (const b of batches) tasks.splice(tasks.indexOf(b), 1);
  const made: AiPlanTask[] = [...urls.values()].map((url, i) => {
    const group = groupOf.get(normPlanUrl(url)) ?? 'other';
    const from = batches.find((b) => b.urls.some((u) => normPlanUrl(u) === normPlanUrl(url))) ?? batches.find((b) => b.page_group === group) ?? batches[0]!;
    return {
      ...from,
      id: `${from.id}-t${i + 1}`,
      title: `New meta title for ${pathOf(url)}`,
      urls: [url],
      page_group: group,
      why: 'The meta title is the blue link in Google; a clear, unique one with the main keyword gets more clicks.',
      change: 'Replace the meta title with the new one (50–60 characters, main keyword near the start).',
    };
  });
  tasks.splice(at, 0, ...made);
  for (const b of batches) rename.set(b.id, made.map((m) => m.id));
  notes.push(`Meta titles: ${made.length} task(s) in month 1, one per page${keep.size ? `; ${keep.size} page(s) keep their current title` : ''}.`);
}

/** Content optimisation candidates: the content audit's pages to improve or refresh, then the page plan's pages to optimise or expand. */
function contentCandidates(ctx: Ctx): AiPlanTask[] {
  const out: AiPlanTask[] = ctx.topUp
    .filter((c) => c.task.category === 'content' && /^(Improve the content|Refresh)/.test(c.task.title))
    .sort((a, b) => priorityOf(b.task.impact, b.task.confidence, b.task.effort) - priorityOf(a.task.impact, a.task.confidence, a.task.effort))
    .map((c) => c.task);
  const rows = (ctx.mapping?.rows ?? [])
    .filter((r) => r.url && (r.action === 'optimise' || r.action === 'expand'))
    .sort((a, b) => b.priority - a.priority);
  for (const r of rows) {
    const near = r.currentPosition !== null && r.currentPosition <= 20;
    out.push({
      id: 'content', week: 3, title: `Optimise the content of ${pathOf(r.url!)}`, urls: [r.url!], keywords: [r.primaryKeyword, ...r.secondaryKeywords.slice(0, 3)].filter(Boolean),
      why: r.action === 'expand'
        ? `The page is too thin to rank for “${r.primaryKeyword}”.`
        : `The page targets “${r.primaryKeyword}”${r.currentPosition ? ` and sits at position ${Math.round(r.currentPosition)}` : ''}; better content can lift it.`,
      change: `Work “${r.primaryKeyword}” and its related searches into the opening, headings and text; add the sections, answers and internal links the ranking pages have.`,
      category: 'content', doer: 'team', impact: near ? 4 : 3, confidence: 3, effort: r.action === 'expand' ? 3 : 2, priority: 0, depends_on: [],
      success_check: `Higher position and more clicks for “${r.primaryKeyword}” in Search Console.`, check_after_days: 28,
      site_wide_item: 'none', page_group: 'none', area: 'content', issue_ids: [], recurring: false,
    });
  }
  return out;
}

/** In place on the checked plan: Month 1 gets per-page meta titles, content optimisation and at least MONTH1_MIN tasks. */
export function shapeMonthOne(plan: AiPlan, ctx: Ctx, notes: string[]): void {
  const month1 = plan.months.find((m) => m.month === 1);
  if (!month1) return;
  const tasks = month1.tasks;
  const rename = new Map<string, string[]>();
  splitMetaTitles(tasks, ctx, rename, notes);

  const all = () => plan.months.flatMap((m) => m.tasks);
  const samePage = (a: AiPlanTask, b: AiPlanTask) => a.category === b.category && a.urls.some((u) => b.urls.some((v) => normPlanUrl(u) === normPlanUrl(v)));
  // A finding already planned in any month is never added again (the other months stay as they are).
  const planned = (t: AiPlanTask) => all().some((x) => sameWork(x, t) || samePage(x, t) || (t.issue_ids.length > 0 && t.issue_ids.some((i) => x.issue_ids.includes(i))));
  let n = 0;
  const add = (t: AiPlanTask) => {
    tasks.push({ ...t, id: `1.m1-${++n}`, priority: priorityOf(t.impact, t.confidence, t.effort) });
  };

  // Content optimisation in Month 1.
  const content = contentCandidates(ctx);
  const isContentOpt = (t: AiPlanTask) => t.category === 'content' && /\b(optimi[sz]e|improve|refresh|expand|update)\b/i.test(t.title);
  let have = tasks.filter(isContentOpt).length;
  for (const t of content) {
    if (have >= MONTH1_CONTENT) break;
    if (planned(t)) continue;
    add(t);
    have++;
  }
  if (have) notes.push(`Content optimisation: ${have} task(s) in month 1.`);

  // At least MONTH1_MIN tasks: findings that may start in month 1, then more content optimisation.
  const pool = [
    ...ctx.topUp
      .filter((c) => c.earliest <= 1 && (c.only === undefined || c.only === 1))
      .sort((a, b) => priorityOf(b.task.impact, b.task.confidence, b.task.effort) - priorityOf(a.task.impact, a.task.confidence, a.task.effort))
      .map((c) => c.task),
    ...content,
  ];
  for (const t of pool) {
    if (tasks.length >= MONTH1_MIN) break;
    if (!planned(t)) add(t);
  }
  if (tasks.length < MONTH1_MIN) notes.push(`Month 1 holds ${tasks.length} tasks: there were no more findings to plan for it.`);

  // Ids in week order; dependencies follow the new ids (a batch that was split points to all its pages).
  tasks.sort((a, b) => a.week - b.week || b.priority - a.priority);
  const ids = new Map<string, string>();
  tasks.forEach((t, i) => {
    const id = `1.${String(i + 1).padStart(2, '0')}`;
    ids.set(t.id, id);
    t.id = id;
  });
  for (const t of all()) {
    t.depends_on = [...new Set(t.depends_on.flatMap((d) => (rename.get(d) ?? [d]).map((x) => ids.get(x) ?? x)))].filter((d) => d !== t.id);
  }
}
