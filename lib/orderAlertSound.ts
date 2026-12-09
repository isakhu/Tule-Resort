'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

const SOUND_STORAGE_KEY = 'tule-staff-order-sound-enabled';
const SOUND_EVENT_NAME = 'tule-staff-order-sound-change';

function subscribeSoundPreference(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === SOUND_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(SOUND_EVENT_NAME, callback);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(SOUND_EVENT_NAME, callback);
  };
}

function readSoundPreference(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

function getServerSoundDefault(): boolean {
  return true;
}

type AudioContextConstructor = typeof AudioContext;

let sharedAudioCtx: AudioContext | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Plays a crisp two-note restaurant/kitchen bell chime via Web Audio API.
 * Fails silently if the browser blocks audio before user interaction.
 */
export function playOrderAlertChime(): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  const triggerNotes = () => {
    const now = ctx.currentTime;
    const notes = [
      { freq: 659.25, start: 0, duration: 0.16 }, // E5
      { freq: 880.0, start: 0.14, duration: 0.28 }, // A5
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.14, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }
  };

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(triggerNotes)
      .catch(() => {});
  } else {
    try {
      triggerNotes();
    } catch {
      // Ignore autoplay errors prior to user interaction
    }
  }
}

export function useOrderSoundAlert() {
  const soundEnabled = useSyncExternalStore(
    subscribeSoundPreference,
    readSoundPreference,
    getServerSoundDefault
  );
  const [audioUnlocked, setAudioUnlocked] = useState(false);

  // Unlock browser AudioContext smoothly on first pointer/keyboard interaction
  useEffect(() => {
    if (!soundEnabled || audioUnlocked || typeof window === 'undefined') return;

    const unlock = () => {
      const ctx = getOrCreateAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      setAudioUnlocked(true);
    };

    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [soundEnabled, audioUnlocked]);

  const toggleSound = useCallback(() => {
    const next = !readSoundPreference();
    try {
      window.localStorage.setItem(SOUND_STORAGE_KEY, String(next));
      window.dispatchEvent(new Event(SOUND_EVENT_NAME));
    } catch {
      // Ignore storage errors in private mode
    }
    if (next) {
      playOrderAlertChime();
    }
  }, []);

  return { soundEnabled, toggleSound };
}
