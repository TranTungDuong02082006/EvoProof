import { useEffect, useState } from 'react';
import { ChevronDown, Monitor, Moon, Sun } from 'lucide-react';

import { mockMode } from './client';
type Appearance = 'auto' | 'light' | 'dark';
const storageKey = 'evoproof.appearance';

function savedAppearance(): Appearance {
  if (!mockMode) return 'auto';
  try {
    const value = localStorage.getItem(storageKey);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    /* Use the session preference when storage is unavailable. */
  }
  return 'auto';
}

function applyAppearance(preference: Appearance) {
  const root = document.documentElement;
  if (preference === 'auto' && ['light', 'dark'].includes(root.dataset.colorMode ?? '')) {
    root.removeAttribute('data-evoproof-theme');
    return;
  }
  const resolved =
    preference === 'auto'
      ? matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : preference;
  root.setAttribute('data-evoproof-theme', resolved);
}

// Apply the preference before React paints the panel.
applyAppearance(savedAppearance());

export function Appearance() {
  const [appearance, setAppearance] = useState<Appearance>(savedAppearance);
  useEffect(() => {
    applyAppearance(appearance);
    try {
      if (mockMode) localStorage.setItem(storageKey, appearance);
    } catch {
      /* Session selection still works. */
    }
    const media = matchMedia('(prefers-color-scheme: dark)');
    const sync = () => applyAppearance(appearance);
    media.addEventListener('change', sync);
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-mode'] });
    return () => {
      media.removeEventListener('change', sync);
      observer.disconnect();
    };
  }, [appearance]);

  if (!mockMode) return null;
  const Icon = appearance === 'dark' ? Moon : appearance === 'light' ? Sun : Monitor;
  return (
    <label className="select">
      <span className="sr-only">Appearance</span>
      <Icon size={16} aria-hidden="true" />
      <select
        aria-label="Appearance"
        value={appearance}
        onChange={(event) => setAppearance(event.target.value as Appearance)}
      >
        <option value="auto">Auto</option>
        <option value="light">Day</option>
        <option value="dark">Night</option>
      </select>
      <ChevronDown size={13} aria-hidden="true" />
    </label>
  );
}
