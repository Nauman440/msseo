'use client';

import { useActionState, useRef } from 'react';
import { COMPETITOR_COUNTRIES, COMPETITOR_LANGUAGES, HVAC_SERVICES, SEED_LIMITS, type KeywordSeeds } from '@seo/core';
import {
  addKeywordsAction, clusterKeywordsAction, researchKeywordsAction, saveKeywordSeedsAction, updateClusterAction, sendClustersToCompetitorsAction,
  type KeywordState,
} from '@/app/keywords/actions';
import { INPUT, Message, Submit } from '@/components/competitors/forms';
import { TagInput } from '@/components/signup/TagInput';
import { Term } from '@/components/ui/Term';

/** 4.1 seeds: country, language, HVAC services, places, brands and extra topics. MSScore serves HVAC companies only. */
export function SeedsForm({ domain, country, language, seeds }: { domain: string; country: string; language: string; seeds: KeywordSeeds }) {
  const [state, action] = useActionState<KeywordState, FormData>(saveKeywordSeedsAction.bind(null, domain), {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="businessType" value="services" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Country
          <select name="country" defaultValue={country} className={INPUT}>
            {COMPETITOR_COUNTRIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Language
          <select name="language" defaultValue={language} className={INPUT}>
            {Object.entries(COMPETITOR_LANGUAGES).map(([code, name]) => (
              <option key={code} value={code}>{name}</option>
            ))}
          </select>
        </label>
      </div>
      <TagInput
        name="services"
        label="HVAC services"
        hint={`The HVAC services you offer, e.g. "AC repair". Up to ${SEED_LIMITS.services}.`}
        placeholder="For example: furnace installation"
        initial={seeds.services}
        suggestions={HVAC_SERVICES}
      />
      <TagInput name="locations" label="Places you serve" hint="Cities or areas. Searches for other places are removed." placeholder="For example: Dallas" initial={seeds.locations} optional />
      <TagInput
        name="brands"
        label="Brands and equipment"
        hint="Brands you install or repair, e.g. Trane, Carrier."
        placeholder="For example: Trane"
        initial={seeds.brands}
        optional
      />
      <TagInput
        name="extra"
        label="Other words customers use"
        hint="Anything your team hears from homeowners: problems, questions, offers."
        placeholder="For example: ac blowing warm air"
        initial={seeds.extra}
        optional
      />
      <div className="flex flex-wrap items-center gap-3">
        <Submit label="Save" busy="Saving…" tone="secondary" />
        <Message state={state} />
      </div>
    </form>
  );
}

/** 4.2–4.7 runs: research (which also builds the clusters) and prompts; the team can rebuild clusters after edits. */
export function KeywordRunButtons({ domain, hasKeywords, hasClusters, audience }: { domain: string; hasKeywords: boolean; hasClusters: boolean; audience: 'team' | 'customer' }) {
  const [research, runResearch] = useActionState<KeywordState>(researchKeywordsAction.bind(null, domain), {});
  const [cluster, runCluster] = useActionState<KeywordState>(clusterKeywordsAction.bind(null, domain), {});
  const [sent, send] = useActionState<KeywordState>(sendClustersToCompetitorsAction.bind(null, domain), {});
  const team = audience === 'team';
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2.5">
        {/* Team tools; customers get these from autopilot. AI questions live on the AI search page. */}
        {team && hasClusters && (
          <form action={send}>
            <Submit label="Use topics to find competitors" busy="Sending…" tone="secondary" />
          </form>
        )}
        {team && hasKeywords && (
          <form action={runCluster}>
            <Submit label="Rebuild topics" busy="Checking Google…" tone="secondary" />
          </form>
        )}
        <form action={runResearch}>
          <Submit label={hasKeywords ? 'Check for new keywords now' : 'Find my keywords now'} busy="Checking Google… (about a minute)" tone={hasKeywords ? 'secondary' : undefined} />
        </form>
      </div>
      {[research, cluster, sent].map((s, i) => (
        <Message key={i} state={s} />
      ))}
    </div>
  );
}

/** Add keywords by hand, or import a CSV (first or "keyword"/"query" column). */
export function AddKeywordsForm({ domain }: { domain: string }) {
  const [state, action] = useActionState<KeywordState, FormData>(addKeywordsAction.bind(null, domain), {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Keywords
        <textarea name="terms" rows={3} placeholder="One per line, or separated by commas" className={`${INPUT} py-2`} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Or a CSV file <span className="text-[13px] font-normal text-ink-3">(for example a Search Console or Google Ads export)</span>
        <input type="file" name="file" accept=".csv,.txt,text/csv,text/plain" className="text-sm file:mr-3 file:min-h-10 file:rounded-control file:border file:border-border-strong file:bg-surface file:px-3 file:font-semibold" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Submit label="Add keywords" busy="Adding…" />
        <Message state={state} />
      </div>
    </form>
  );
}

const SCALE = [1, 2, 3, 4, 5];

/** 4.6 hand-set business value and chance to rank; saved as soon as one changes. */
export function ClusterScores({ domain, id, name, businessValue, rankingChance }: { domain: string; id: string; name: string; businessValue: number; rankingChance: number }) {
  const form = useRef<HTMLFormElement>(null);
  const [, action] = useActionState<KeywordState, FormData>(updateClusterAction.bind(null, domain, id), {});
  const select = (field: 'businessValue' | 'rankingChance', label: string, value: number) => (
    <label className="flex min-w-[100px] flex-col gap-1 text-[12px] font-bold text-ink-2">
      <Term k={field === 'businessValue' ? 'value' : 'chance'}>{label}</Term>
      <select name={field} defaultValue={value} aria-label={`${label} for ${name}`} onChange={() => form.current?.requestSubmit()} className={`${INPUT} text-sm text-ink`}>
        {SCALE.map((n) => (
          <option key={n} value={n}>{n}</option>
        ))}
      </select>
    </label>
  );
  return (
    <form ref={form} action={action} className="flex flex-wrap gap-3">
      {select('businessValue', 'Value to you', businessValue)}
      {select('rankingChance', 'Chance to rank', rankingChance)}
    </form>
  );
}
