import type { Place } from '@jobfily/shared';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { searchPlaces } from './api';
import { countryName } from './countries';

/** How long typing must pause before the places are looked up. */
const PAUSE_MS = 150;

/** "Beirut, Lebanon" or "Porto, Porto District, Portugal": what an option says after the city. */
const where = (p: Place) =>
  [p.region !== p.city ? p.region : null, countryName(p.country)].filter(Boolean).join(', ');

/**
 * The city, typed or picked: as you type, matching places drop down under the box (arrow keys and
 * Enter, or a tap, pick one; Escape closes the list). A typed city that matches nothing is kept as
 * typed.
 */
export function CityField({
  value,
  onType,
  onPick,
}: {
  value: string | null | undefined;
  onType: (city: string) => void;
  onPick: (place: Place) => void;
}) {
  const id = useId();
  const listId = `${id}-places`;
  const [places, setPlaces] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [typed, setTyped] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // Looks the typed text up, once typing pauses; an older answer never replaces a newer one.
  useEffect(() => {
    const q = (typed ?? '').trim();
    if (q.length < 2) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      searchPlaces(q, null, abort.signal).then(
        (found) => {
          setPlaces(found);
          setActive(found.length > 0 ? 0 : -1);
          setOpen(found.length > 0);
        },
        () => {
          // No suggestions this time: the city is kept as typed.
          if (!abort.signal.aborted) setOpen(false);
        },
      );
    }, PAUSE_MS);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [typed]);

  // A tap outside closes the list.
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  function pick(place: Place) {
    onPick(place);
    setOpen(false);
    setPlaces([]);
    setTyped(null);
  }

  /** The keyboard left the box: the list closes, and a search still on its way opens nothing. */
  function leave() {
    setOpen(false);
    setTyped(null);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!open || places.length === 0) {
      if (e.key === 'ArrowDown' && places.length > 0) {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % places.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a <= 0 ? places.length - 1 : a - 1));
    } else if (e.key === 'Enter' && active >= 0) {
      // Picks the place instead of sending the step.
      e.preventDefault();
      pick(places[active]!);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  }

  const showing = open && places.length > 0;
  return (
    <div
      className="field span-all combo"
      ref={box}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) leave();
      }}
    >
      <label htmlFor={id} className="field-label">
        City
      </label>
      <input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={listId}
        aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder="Start typing your city"
        value={value ?? ''}
        onChange={(e) => {
          onType(e.target.value);
          setTyped(e.target.value);
          if (e.target.value.trim().length < 2) setOpen(false);
        }}
        onKeyDown={onKeyDown}
      />
      {/* A list that scrolls would otherwise be a stop for the Tab key. */}
      <ul
        id={listId}
        role="listbox"
        aria-label="Places"
        className="combo-list"
        tabIndex={-1}
        hidden={!showing}
      >
        {places.map((p, i) => (
          <li
            key={`${p.city}-${p.region ?? ''}-${p.country}`}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            className={i === active ? 'active' : undefined}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => pick(p)}
          >
            <span className="combo-city">{p.city}</span>
            <span className="combo-where">{where(p)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
