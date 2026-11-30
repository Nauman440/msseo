import type { MappingWorkspace } from '../mapping/mapping';
import type { ReportModel, ReportPage } from '../types';
import type { AiPlan, AiPlanTask, TaskCategory } from './ai-plan';
import type { CleanupPage } from './cleanup';
import { sameWork } from './plan-dedupe';
import { isKeep, normPlanUrl } from './plan-prompt';
import type { TopUpCandidate } from './plan-topup';

/**
 * Month 1 of the plan (2026-11-30, user requests; the other months are left as they are):
 * - one "New meta title" task per page instead of one batch per page group;
 * - the XML sitemap (create, then submit in Search Console);
 * - per page: content optimisation, thin content, H2–H6 heading structure and internal links,
 *   built from the crawl itself so even a small site gets them, never only from optional data;
 * - more than 25 tasks (`MONTH1_MIN`), topped up from findings only, never filler.
 */
export const MONTH1_MIN = 26;
/** Most pages one kind of per-page work covers in Month 1. */
export const MONTH1_PER_KIND = 10;
const THIN_WORDS = 300;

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
  report?: ReportModel | null;
};

const base = (o: Partial<AiPlanTask> & Pick<AiPlanTask, 'title' | 'why' | 'change' | 'category' | 'success_check'>): AiPlanTask => ({
  id: 'm1', week: 2, urls: [], keywords: [], doer: 'team', impact: 3, confidence: 3, effort: 2, priority: 0, depends_on: [], check_after_days: 28,
  site_wide_item: 'none', page_group: 'none', area: '', issue_ids: [], recurring: false, ...o,
});

/** One meta title task per page: replaces Month 1's meta title batches (in place). */
function splitMetaTitles(tasks: AiPlanTask[], ctx: Ctx, rename: Map<string, string[]>, notes: string[]): void {
  const batches = tasks.filter((t) => t.site_wide_item === 'meta_title');
  if (!batches.length) return;
  // Pages with a new drafted title, plus pages that need one and have no row; a good current title is kept.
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

// ---- Per-page work from the crawl --------------------------------------------------------------

type Kind = 'content' | 'thin' | 'headings' | 'links' | 'sitemap';
/** Which kind of Month 1 work a task already is (the model's own tasks count too). */
function kindOf(t: AiPlanTask): Kind | null {
  const s = `${t.title} ${t.change}`.toLowerCase();
  if (/\bsitemap\b/.test(s)) return 'sitemap';
  if (/\bthin\b|\bexpand\b.*\bcontent\b|\bword count\b/.test(s)) return 'thin';
  if (/\bh2\b|\bh3\b|\bh2[–-]h6\b|\bsub-?headings?\b|\bheading (?:structure|hierarchy|order|levels?)\b/.test(s)) return 'headings';
  if (/\binternal links?\b/.test(s)) return 'links';
  if (t.category === 'content' && /\b(optimi[sz]e|improve|refresh|rewrite|update)\b/.test(s)) return 'content';
  return null;
}

/** Pages whose text a person works on: indexable, not policy or contact pages; homepage and money pages first. */
const RANK: Record<string, number> = { home: 0, service: 1, service_location: 1, location: 2, category: 3, about: 5, blog_post: 6, blog_index: 7 };
const SKIP = /\/(privacy|terms|cookies?|refund|returns?|shipping|legal|gdpr|disclaimer|policies|policy|cart|checkout|my-account|account|login|wp-login|search|tag|author)\b/i;
function workPages(report: ReportModel | null | undefined, priority: Map<string, number>): ReportPage[] {
  return (report?.pages ?? [])
    .filter((p) => !p.noindex && p.pageType !== 'legal' && p.pageType !== 'contact' && !SKIP.test(pathOf(p.url)))
    .sort((a, b) => (RANK[a.pageType ?? ''] ?? 4) - (RANK[b.pageType ?? ''] ?? 4) || (priority.get(normPlanUrl(b.url)) ?? 0) - (priority.get(normPlanUrl(a.url)) ?? 0) || a.url.length - b.url.length);
}

/** Pages an audit check names (its affected addresses), as normalised keys. */
function issuePages(report: ReportModel | null | undefined, rules: RegExp): Map<string, string> {
  const out = new Map<string, string>();
  for (const i of report?.issues ?? []) {
    if (!rules.test(i.ruleId) || (i.status !== 'fail' && i.status !== 'warn')) continue;
    for (const u of i.urls) out.set(normPlanUrl(u), i.ruleId);
  }
  return out;
}

function perPageTasks(ctx: Ctx): AiPlanTask[] {
  const rows = new Map((ctx.mapping?.rows ?? []).filter((r) => r.url).map((r) => [normPlanUrl(r.url!), r]));
  const priority = new Map([...rows].map(([k, r]) => [k, r.priority]));
  const contentWhy = new Map((ctx.topUp ?? []).filter((c) => c.task.category === 'content' && c.task.urls.length === 1).map((c) => [normPlanUrl(c.task.urls[0]!), c.task.why]));
  const pages = workPages(ctx.report, priority);
  const keywordOf = (p: ReportPage) => rows.get(normPlanUrl(p.url))?.primaryKeyword || p.h1 || (p.title ?? '').split(/\s[|–—-]\s/)[0] || '';
  const support = (p: ReportPage) => rows.get(normPlanUrl(p.url))?.secondaryKeywords?.slice(0, 3) ?? [];
  const headingIssues = issuePages(ctx.report, /^(2\.3\.[2345]|2\.8\.5)(-|$)/);
  const linkIssues = issuePages(ctx.report, /^(1\.12\.[127]|2\.6\.[13])(-|$)/);
  const out: AiPlanTask[] = [];
  const add = (cat: TaskCategory, kind: Kind, t: Omit<Parameters<typeof base>[0], 'category'>) => out.push(base({ ...t, category: cat, area: kind }));

  const thin = pages.filter((p) => p.words > 0 && p.words < THIN_WORDS && p.pageType !== 'home').slice(0, MONTH1_PER_KIND);
  for (const p of thin) {
    const kw = keywordOf(p);
    add('content', 'thin', {
      title: `Expand the thin content on ${pathOf(p.url)}`, urls: [p.url], keywords: [kw, ...support(p)].filter(Boolean), week: 3, impact: 4, effort: 3,
      issue_ids: [], why: `Only ${p.words} words: Google rarely ranks a page this thin${kw ? ` for “${kw}”` : ''}.`,
      change: `Add a 150–250 word section answering what visitors need (what it is, who it is for, how it works, cost), then pass ${THIN_WORDS} words.`,
      success_check: `The page has ${THIN_WORDS}+ useful words and gains impressions in Search Console.`,
    });
  }
  const thinKeys = new Set(thin.map((p) => normPlanUrl(p.url)));
  for (const p of pages.filter((x) => !thinKeys.has(normPlanUrl(x.url))).slice(0, MONTH1_PER_KIND)) {
    const kw = keywordOf(p);
    const row = rows.get(normPlanUrl(p.url));
    add('content', 'content', {
      title: `Optimise the content of ${pathOf(p.url)}`, urls: [p.url], keywords: [kw, ...support(p)].filter(Boolean), week: 3, impact: row?.currentPosition && row.currentPosition <= 20 ? 4 : 3, effort: 2,
      why: contentWhy.get(normPlanUrl(p.url)) ?? (row?.currentPosition ? `Ranks at #${Math.round(row.currentPosition)} for “${kw}”; better content can lift it.` : kw ? `The page should rank for “${kw}”; its text does not cover the topic fully yet.` : 'The page text does not yet cover what searchers look for.'),
      change: `Rework the opening and body around “${kw || 'the main topic'}” and related searches; cover the subtopics and questions ranking pages cover.`,
      success_check: `Higher position and more clicks${kw ? ` for “${kw}”` : ''} in Search Console.`,
    });
  }
  const headed = [...pages].sort((a, b) => Number(headingIssues.has(normPlanUrl(b.url))) - Number(headingIssues.has(normPlanUrl(a.url)))).slice(0, MONTH1_PER_KIND);
  for (const p of headed) {
    const rule = headingIssues.get(normPlanUrl(p.url));
    add('on_page', 'headings', {
      title: `Fix the H2–H6 heading structure on ${pathOf(p.url)}`, urls: [p.url], keywords: support(p), week: 2, impact: 3, effort: 1, issue_ids: rule ? [rule] : [],
      why: rule ? `The audit found a heading problem here (${rule}): skipped levels, styling headings or off-topic headings.` : 'Clear H2–H6 headings tell Google and AI tools what each part of the page covers.',
      change: 'Order H2–H6 with no skipped levels: one H2 per subtopic using related searches, question H2s for common questions, no styling-only headings.',
      success_check: 'The next audit shows no heading-order or styling-heading problems on this page.',
    });
  }
  const linked = pages.filter((p) => linkIssues.has(normPlanUrl(p.url)) || (rows.get(normPlanUrl(p.url))?.linksToAdd?.length ?? 0) > 0).slice(0, MONTH1_PER_KIND);
  for (const p of linked) {
    const from = rows.get(normPlanUrl(p.url))?.linksToAdd ?? [];
    const rule = linkIssues.get(normPlanUrl(p.url));
    add('on_page', 'links', {
      title: `Add internal links to ${pathOf(p.url)}`, urls: [p.url], keywords: [keywordOf(p)].filter(Boolean), week: 4, impact: 3, effort: 1, issue_ids: rule ? [rule] : [],
      why: rule ? `Few pages link here (${rule}), so Google sees it as less important.` : `${from.length} related page(s) mention this topic but do not link here yet.`,
      change: from.length ? `Add a link with a descriptive anchor from ${from.slice(0, 3).map((f) => pathOf(f.from)).join(', ')}.` : 'Add links with descriptive anchors from 2–3 related pages.',
      success_check: 'The page receives links from at least 3 related pages in the next audit.',
    });
  }
  return out;
}

function sitemapTasks(report: ReportModel | null | undefined): AiPlanTask[] {
  const found = report?.sitemap.found ?? false;
  const problems = (report?.issues ?? []).filter((i) => /^1\.4\./.test(i.ruleId) && (i.status === 'fail' || i.status === 'warn')).map((i) => i.ruleId);
  return [
    base({
      title: found && !problems.length ? 'Check the XML sitemap lists every indexable page' : 'Create the XML sitemap with every indexable page', category: 'technical', week: 1, impact: 5, confidence: 4, effort: 1, doer: 'automatic_no_approval', issue_ids: problems, area: 'sitemap',
      why: found ? 'The sitemap tells Google which pages to crawl; it must list only live, indexable pages.' : 'The site has no XML sitemap, so Google may miss pages.',
      change: 'One sitemap.xml with every indexable page (no redirects, 404s or noindex pages), named in robots.txt.',
      success_check: 'sitemap.xml loads and lists every indexable page.', check_after_days: 7,
    }),
    base({
      title: 'Submit the XML sitemap in Google Search Console', category: 'technical', week: 1, impact: 4, confidence: 4, effort: 1, area: 'sitemap',
      why: 'A submitted sitemap is read sooner and Search Console reports which pages are indexed.',
      change: 'Search Console → Sitemaps: submit sitemap.xml and check it reads “Success”.',
      success_check: 'Search Console shows the sitemap as read with its pages discovered.', check_after_days: 7,
    }),
  ];
}

/** In place on the checked plan: Month 1 gets per-page meta titles, the sitemap, per-page content and heading work, and at least MONTH1_MIN tasks. */
export function shapeMonthOne(plan: AiPlan, ctx: Ctx, notes: string[]): void {
  const month1 = plan.months.find((m) => m.month === 1);
  if (!month1) return;
  const tasks = month1.tasks;
  const rename = new Map<string, string[]>();
  splitMetaTitles(tasks, ctx, rename, notes);

  // Per-page work replaces a Month 1 task of the same kind that names no page ("Fix headings across the site").
  const fresh = [...sitemapTasks(ctx.report), ...perPageTasks(ctx)];
  const kinds = new Set(fresh.map((t) => t.area));
  for (const t of [...tasks]) {
    const k = kindOf(t);
    if (k && k !== 'sitemap' && kinds.has(k) && !t.urls.length) {
      tasks.splice(tasks.indexOf(t), 1);
      notes.push(`"${t.title}" is split into one task per page.`);
    }
  }
  const covers = (t: AiPlanTask, k: Kind, url?: string) => tasks.some((x) => kindOf(x) === k && (!url || x.urls.some((u) => normPlanUrl(u) === normPlanUrl(url))));
  let n = 0;
  const push = (t: AiPlanTask) => tasks.push({ ...t, id: `1.m1-${++n}`, priority: priorityOf(t.impact, t.confidence, t.effort) });
  const counts: Record<string, number> = {};
  for (const t of fresh) {
    const k = t.area as Kind;
    if (k === 'sitemap' ? tasks.some((x) => kindOf(x) === 'sitemap' && /submit/i.test(x.title) === /submit/i.test(t.title)) : covers(t, k, t.urls[0])) continue;
    push(t);
    counts[k] = (counts[k] ?? 0) + 1;
  }
  const said = Object.entries(counts).map(([k, c]) => `${c} ${({ sitemap: 'sitemap', content: 'content optimisation', thin: 'thin content', headings: 'H2–H6 heading', links: 'internal link' } as Record<string, string>)[k]}`);
  if (said.length) notes.push(`Month 1 per-page work added: ${said.join(', ')} task(s).`);

  // At least MONTH1_MIN tasks: findings that may start in month 1 and are not planned in any month yet.
  const all = () => plan.months.flatMap((m) => m.tasks);
  const samePage = (a: AiPlanTask, b: AiPlanTask) => a.category === b.category && a.urls.some((u) => b.urls.some((v) => normPlanUrl(u) === normPlanUrl(v)));
  const planned = (t: AiPlanTask) => all().some((x) => sameWork(x, t) || samePage(x, t) || (t.issue_ids.length > 0 && t.issue_ids.some((i) => x.issue_ids.includes(i))));
  const pool = ctx.topUp
    .filter((c) => c.earliest <= 1 && (c.only === undefined || c.only === 1))
    .sort((a, b) => priorityOf(b.task.impact, b.task.confidence, b.task.effort) - priorityOf(a.task.impact, a.task.confidence, a.task.effort))
    .map((c) => c.task);
  for (const t of pool) {
    if (tasks.length >= MONTH1_MIN) break;
    if (!planned(t)) push(t);
  }
  if (tasks.length < MONTH1_MIN) notes.push(`Month 1 holds ${tasks.length} tasks: the site has too few pages and findings for more.`);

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
