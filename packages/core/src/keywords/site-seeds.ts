import { z } from 'zod';
import type { OpenAiClient } from '../providers/openai';
import type { ReportPage } from '../types';
import { DEFAULT_HVAC_SERVICES } from '../industry';
import type { BusinessType } from './types';

/**
 * Research inputs for a website the customer added after sign-up: its services and places come from
 * its own audited pages (titles and H1s), never from the first website's onboarding answers. OpenAI
 * reads the page titles when it is set up; otherwise service and place pages are read directly.
 * MSScore serves HVAC companies only, so the business type is always "services" and a site whose
 * pages name no service starts from the core HVAC services.
 */
export type SiteSeeds = { services: string[]; locations: string[]; businessType: BusinessType; tokens: number };

const SEPARATORS = /\s+[|–—-]\s+|\s*:\s+/;
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "AC Repair in Dallas | Brand" → { service: "AC repair", place: "Dallas" }. */
export function splitServicePlace(text: string, brand: string | null): { service: string | null; place: string | null } {
  const parts = text.split(SEPARATORS).map(tidy).filter(Boolean);
  const b = brand?.toLowerCase().trim();
  const main = parts.find((p) => !b || !p.toLowerCase().includes(b)) ?? parts[0] ?? '';
  const m = main.match(/^(.*?)\s+(?:in|near|for|across|serving)\s+([A-Z][\w .'-]{2,40})$/);
  const service = tidy((m ? m[1]! : main).replace(/\b(best|top|professional|affordable|trusted|#1|services?|company)\b/gi, ' ')) || null;
  const place = m ? tidy(m[2]!.replace(/,.*$/, '')) : null;
  return { service: service && service.length >= 3 && service.split(' ').length <= 5 ? cap(service.toLowerCase()) : null, place };
}

export function seedsFromPagesHeuristic(pages: ReportPage[], brand: string | null): Omit<SiteSeeds, 'tokens'> {
  const services = new Map<string, number>();
  const places = new Map<string, number>();
  for (const p of pages.filter((x) => /^(service|location|service_location|category|other)$/.test(x.pageType ?? ''))) {
    const r = splitServicePlace(p.h1 ?? p.title ?? '', brand);
    if (r.service) services.set(r.service, (services.get(r.service) ?? 0) + 1);
    if (r.place) places.set(r.place, (places.get(r.place) ?? 0) + 1);
  }
  const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
  const found = top(services, 8);
  return { services: found.length ? found : [...DEFAULT_HVAC_SERVICES], locations: top(places, 5), businessType: 'services' };
}

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['services', 'places'],
  properties: {
    services: { type: 'array', items: { type: 'string' } },
    places: { type: 'array', items: { type: 'string' } },
  },
};
const parse = z.object({ services: z.array(z.string()), places: z.array(z.string()) });

export async function seedsFromPages(pages: ReportPage[], ai: OpenAiClient | null, brand: string | null): Promise<SiteSeeds> {
  const plain = seedsFromPagesHeuristic(pages, brand);
  if (!ai || !pages.length) return { ...plain, tokens: 0 };
  try {
    const r = await ai.generateJson({
      name: 'site_seeds',
      system:
        'This is an HVAC company\'s website. From its page titles and H1s, list the HVAC services it offers and where. "services": 3–8 short HVAC service names as homeowners search for them ' +
        '(e.g. "AC repair", "furnace installation", "heat pump replacement", "duct cleaning"), no brand names, no places, nothing outside heating, cooling, ventilation, ' +
        'water heaters and indoor air quality. "places": the cities or areas it serves. Only use what the titles show.',
      user: JSON.stringify({ brand, pages: pages.slice(0, 30).map((p) => ({ url: p.url, title: p.title, h1: p.h1, type: p.pageType })) }),
      jsonSchema: schema,
      parse,
      maxOutputTokens: 400,
      timeoutMs: 30_000,
    });
    const clean = (xs: string[], n: number) => [...new Set(xs.map(tidy).filter((x) => x.length >= 2 && x.length <= 60))].slice(0, n);
    const services = clean(r.data.services, 8);
    return services.length
      ? { services, locations: clean(r.data.places, 5), businessType: 'services', tokens: r.tokens }
      : { ...plain, tokens: r.tokens };
  } catch {
    return { ...plain, tokens: 0 };
  }
}
