import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Search } from 'lucide-react';

export interface AddressSuggestion {
  displayName: string;
  addressLine: string;
  country: string;
  state: string;
  city: string;
  pinCode: string;
  lat: number;
  lng: number;
  provider: string;
}

interface AddressAutocompleteProps {
  value: string;
  onChange: (val: string) => void;
  onSelect: (suggestion: AddressSuggestion) => void;
  placeholder?: string;
  className?: string;
}

export const AddressAutocomplete: React.FC<AddressAutocompleteProps> = ({
  value,
  onChange,
  onSelect,
  placeholder = 'Start typing street, building, sector, city...',
  className = '',
}) => {
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<number | null>(null);
  const skipNextSearchRef = useRef(false);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    const trimmed = value.trim();
    if (trimmed.length < 4) {
      setSuggestions([]);
      setError(null);
      return;
    }

    debounceRef.current = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/geocode/suggest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Could not load address suggestions.');
          setSuggestions([]);
          return;
        }
        const list: AddressSuggestion[] = Array.isArray(data.suggestions) ? data.suggestions : [];
        setSuggestions(list);
        setOpen(list.length > 0);
      } catch {
        setError('Address autocomplete timed out.');
        setSuggestions([]);
      } finally {
        setLoading(false);
      }
    }, 450);

    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [value]);

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
        <input
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          placeholder={placeholder}
          autoComplete="off"
          className={`w-full rounded-lg border border-slate-300 bg-white pl-8 pr-8 py-2 text-xs text-[#0B1F3A] focus:border-[#1D4ED8] focus:outline-none ${className}`}
        />
        {loading && (
          <Loader2 className="absolute right-2.5 top-2.5 h-3.5 w-3.5 animate-spin text-[#1D4ED8]" />
        )}
      </div>

      {error && <div className="mt-1 text-[11px] text-amber-700">{error}</div>}

      {open && suggestions.length > 0 && (
        <ul className="absolute z-40 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg divide-y divide-slate-100">
          {suggestions.map((s, idx) => (
            <li key={`${s.lat}-${s.lng}-${idx}`}>
              <button
                type="button"
                onClick={() => {
                  skipNextSearchRef.current = true;
                  onSelect(s);
                  setOpen(false);
                  setSuggestions([]);
                }}
                className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left text-xs hover:bg-blue-50 cursor-pointer"
              >
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" />
                <div className="min-w-0">
                  <div className="font-medium text-[#0B1F3A] leading-snug">{s.displayName}</div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                    {[s.city, s.state, s.pinCode].filter(Boolean).join(', ')} · {s.lat.toFixed(4)}, {s.lng.toFixed(4)}
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
