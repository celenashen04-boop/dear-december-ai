'use client';
/* A small search box with a suggestion list (ARIA combobox). Used for the globe's place search
 * and for choosing a city when sealing a letter. Arrow keys move, Enter picks, Escape closes. */
import { useId, useState } from 'react';
import { searchPlaces } from '../lib/regions';

export type Option = { id: string; label: string; sub: string };

export default function SearchBox<T extends Option>({ options, value, onPick, label, placeholder, className = '' }:
  { options: T[]; value?: T; onPick: (o: T) => void; label: string; placeholder: string; className?: string }) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const results = searchPlaces(options, query);
  function pick(o: T) { onPick(o); setQuery(''); setOpen(false); }
  return <div className={`search-box ${className}`}>
    <label htmlFor={`${id}-in`} className="sr-only">{label}</label>
    <svg className="search-icon" viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="m13 13 4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
    <input id={`${id}-in`} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list"
      aria-activedescendant={open && results[active] ? `${id}-${active}` : undefined} autoComplete="off"
      value={open ? query : value ? `${value.label}${value.sub ? `, ${value.sub}` : ''}` : query}
      placeholder={placeholder}
      onFocus={() => { setOpen(true); setActive(0); }}
      onBlur={() => setTimeout(() => setOpen(false), 120)}
      onChange={e => { setQuery(e.target.value); setOpen(true); setActive(0); }}
      onKeyDown={e => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(results.length - 1, a + 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
        else if (e.key === 'Enter' && open && results[active]) { e.preventDefault(); pick(results[active]); (e.target as HTMLInputElement).blur(); }
        else if (e.key === 'Escape') { setOpen(false); setQuery(''); }
      }} />
    {open && <ul id={`${id}-list`} role="listbox" className="search-list">
      {results.length ? results.map((o, i) => <li key={o.id} id={`${id}-${i}`} role="option" aria-selected={i === active}
        onMouseDown={e => { e.preventDefault(); pick(o); }} onMouseEnter={() => setActive(i)}>
        <span>{o.label}</span><small>{o.sub}</small>
      </li>) : <li className="search-empty" role="option" aria-selected="false" aria-disabled="true">No place by that name yet</li>}
    </ul>}
  </div>;
}
