'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  combinePhoneWithDialCode,
  getDialCodeForCountry,
  sanitizeDialCodeInput,
  splitPhoneByCountry,
} from '@/lib/countries';

interface PhoneInputWithCountryCodeProps {
  value: string;
  country?: string | null;
  onChange: (combinedValue: string) => void;
  placeholder?: string;
  required?: boolean;
  readOnly?: boolean;
  id?: string;
}

/**
 * Paired Country Dial Code (+XX) + Local Phone Number input.
 * Keeps dial code strictly separate from local digits in UI state while emitting canonical
 * "+<dial><local>" strings, avoiding any re-parse loops while typing numbers starting with "91", etc.
 */
export default function PhoneInputWithCountryCode({
  value,
  country,
  onChange,
  placeholder = 'e.g. 9876543210',
  required = false,
  readOnly = false,
  id,
}: PhoneInputWithCountryCodeProps) {
  const initialSplit = splitPhoneByCountry(value, country);
  const [dialCode, setDialCode] = useState<string>(initialSplit.dialCode);
  const [localNumber, setLocalNumber] = useState<string>(initialSplit.localNumber);

  // Tracks the exact combined value we last emitted so internal keystrokes never re-trigger parsing.
  const lastEmittedRef = useRef<string | null>(null);
  const prevCountryRef = useRef(country);
  const isPastingRef = useRef(false);

  // Sync from external value changes (initialPlace, initialEnquiry, leadToEdit, form clear, country switch)
  useEffect(() => {
    const countryChanged = prevCountryRef.current !== country;
    if (countryChanged) {
      prevCountryRef.current = country;
    }

    if (value === lastEmittedRef.current && !countryChanged) {
      return;
    }

    const next = splitPhoneByCountry(value, country);
    if (!value && countryChanged) {
      setDialCode(getDialCodeForCountry(country));
      setLocalNumber('');
    } else {
      setDialCode(next.dialCode);
      setLocalNumber(next.localNumber);
    }
    lastEmittedRef.current = value || '';
  }, [value, country]);

  const emitCombined = (nextDial: string, nextLocal: string) => {
    const combined = combinePhoneWithDialCode(nextDial, nextLocal);
    lastEmittedRef.current = combined;
    onChange(combined);
  };

  const handleDialChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return;
    const nextDial = sanitizeDialCodeInput(e.target.value);
    setDialCode(nextDial);
    if (localNumber) {
      emitCombined(nextDial, localNumber);
    }
  };

  const handleDialBlur = () => {
    if (readOnly) return;
    if (dialCode === '+' || !dialCode) {
      const fallback = getDialCodeForCountry(country);
      setDialCode(fallback);
      if (localNumber) {
        emitCombined(fallback, localNumber);
      }
    }
  };

  const handleLocalChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return;
    const rawInput = e.target.value;
    const trimmed = rawInput.trim();
    const wasPasted = isPastingRef.current;
    isPastingRef.current = false;

    const unwrapped = trimmed.replace(/^\(([^)]+)\)/, '$1').trim();
    const digitsOnly = rawInput.replace(/[^0-9]/g, '');
    const isAutofillJump = digitsOnly.length > localNumber.length + 2;

    // Split international/trunk prefixes on paste, browser autofill, or explicit "+" / "00" entry
    if (
      wasPasted ||
      isAutofillJump ||
      unwrapped.startsWith('+') ||
      (unwrapped.startsWith('00') && digitsOnly.length > 8)
    ) {
      const split = splitPhoneByCountry(trimmed, country);
      setDialCode(split.dialCode);
      setLocalNumber(split.localNumber);
      emitCombined(split.dialCode, split.localNumber);
      return;
    }

    setLocalNumber(digitsOnly);
    emitCombined(dialCode, digitsOnly);
  };

  return (
    <div style={{ display: 'flex', gap: '8px', alignItems: 'stretch' }}>
      <input
        type="text"
        inputMode="tel"
        aria-label="Country dial code"
        title={readOnly ? 'Locked from source record' : 'Country dial code (auto-filled from Country; editable)'}
        value={dialCode}
        readOnly={readOnly}
        onBlur={handleDialBlur}
        onChange={handleDialChange}
        className="input-field"
        style={{
          width: '74px',
          flexShrink: 0,
          textAlign: 'center',
          fontWeight: 700,
          color: readOnly ? 'var(--text-muted)' : '#a5b4fc',
          background: readOnly ? 'rgba(15, 23, 42, 0.55)' : undefined,
          cursor: readOnly ? 'not-allowed' : undefined,
          opacity: readOnly ? 0.85 : 1,
          paddingLeft: '6px',
          paddingRight: '6px',
        }}
      />
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        placeholder={placeholder}
        value={localNumber}
        readOnly={readOnly}
        onPaste={(e) => {
          if (readOnly) {
            e.preventDefault();
            return;
          }
          isPastingRef.current = true;
        }}
        onChange={handleLocalChange}
        className="input-field"
        style={{
          flex: 1,
          minWidth: 0,
          background: readOnly ? 'rgba(15, 23, 42, 0.55)' : undefined,
          color: readOnly ? 'var(--text-secondary)' : undefined,
          cursor: readOnly ? 'not-allowed' : undefined,
          opacity: readOnly ? 0.85 : 1,
        }}
        required={required}
      />
    </div>
  );
}
