// Places people can search on the globe: continents, countries and cities.
// Each place lists the cities it covers, so the tree can count only that place's letters.
import { cities } from './data';

export type Place = { id: string; label: string; sub: string; kind: 'world' | 'continent' | 'country' | 'city'; cityIds: string[]; center: [number, number] };

// California and Hawaii are listed as their own "country" in data.ts; they belong to the United States here.
const COUNTRY_OF: Record<string, string> = { California: 'United States', Hawaii: 'United States' };
const CONTINENT_OF: Record<string, string> = {
  'United States': 'North America', Canada: 'North America', Mexico: 'North America',
  Colombia: 'South America', Peru: 'South America', Brazil: 'South America', Argentina: 'South America',
  'United Kingdom': 'Europe', France: 'Europe', Germany: 'Europe', Netherlands: 'Europe', Sweden: 'Europe', Norway: 'Europe',
  Spain: 'Europe', Portugal: 'Europe', Italy: 'Europe', Poland: 'Europe', Ukraine: 'Europe', 'Türkiye': 'Europe',
  Egypt: 'Africa', Kenya: 'Africa', Nigeria: 'Africa', 'South Africa': 'Africa',
  'United Arab Emirates': 'Asia', India: 'Asia', Bangladesh: 'Asia', Thailand: 'Asia', Singapore: 'Asia', Malaysia: 'Asia',
  Indonesia: 'Asia', Philippines: 'Asia', Vietnam: 'Asia', Taiwan: 'Asia', 'Hong Kong': 'Asia', China: 'Asia',
  'South Korea': 'Asia', Japan: 'Asia', Australia: 'Oceania', 'New Zealand': 'Oceania',
};
export const countryOf = (c: { country: string }) => COUNTRY_OF[c.country] ?? c.country;

const centerOf = (ids: string[]): [number, number] => {
  const cs = cities.filter(c => ids.includes(c.id));
  return [cs.reduce((a, c) => a + c.lng, 0) / cs.length, cs.reduce((a, c) => a + c.lat, 0) / cs.length];
};
const group = (key: (c: (typeof cities)[number]) => string) => {
  const m = new Map<string, string[]>();
  for (const c of cities) { const k = key(c); m.set(k, [...(m.get(k) ?? []), c.id]); }
  return [...m].sort((a, b) => a[0].localeCompare(b[0]));
};

export const WORLD: Place = { id: 'world', label: 'The whole world', sub: 'Every letter', kind: 'world', cityIds: cities.map(c => c.id), center: [0, 20] };
export const places: Place[] = [
  WORLD,
  ...group(c => CONTINENT_OF[countryOf(c)] ?? 'Elsewhere').map(([name, ids]) => ({ id: `continent:${name}`, label: name, sub: 'Region', kind: 'continent' as const, cityIds: ids, center: centerOf(ids) })),
  ...group(countryOf).map(([name, ids]) => ({ id: `country:${name}`, label: name, sub: CONTINENT_OF[name] ?? 'Country', kind: 'country' as const, cityIds: ids, center: centerOf(ids) })),
  ...[...cities].sort((a, b) => a.name.localeCompare(b.name)).map(c => ({ id: `city:${c.id}`, label: c.name, sub: c.country, kind: 'city' as const, cityIds: [c.id], center: [c.lng, c.lat] as [number, number] })),
];

/** Places whose name (or country, for cities) starts with or contains the query; best matches first. */
export function searchPlaces<T extends { label: string; sub: string }>(list: T[], query: string, max = 8): T[] {
  const q = query.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!q) return list.slice(0, max);
  const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const score = (p: T) => plain(p.label).startsWith(q) ? 0 : plain(p.label).includes(q) ? 1 : plain(p.sub).includes(q) ? 2 : 9;
  return list.map(p => [p, score(p)] as const).filter(([, s]) => s < 9).sort((a, b) => a[1] - b[1]).slice(0, max).map(([p]) => p);
}
