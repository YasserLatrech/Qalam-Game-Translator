import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EndpointCircuitBreaker } from '../src/infrastructure/providers/circuitBreaker';

describe('EndpointCircuitBreaker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-17T02:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('tracks per-slot cooldowns with expiry TTL and stores diagnostic reasons', () => {
    const breaker = new EndpointCircuitBreaker();
    expect(breaker.isOpen('pollinations')).toBe(false);

    breaker.trip('pollinations', 46_000, undefined, '402_FREE_LIMIT');
    expect(breaker.isOpen('pollinations')).toBe(true);
    expect(breaker.getReason('pollinations')).toBe('402_FREE_LIMIT');

    vi.advanceTimersByTime(45_999);
    expect(breaker.isOpen('pollinations')).toBe(true);

    vi.advanceTimersByTime(2);
    expect(breaker.isOpen('pollinations')).toBe(false);
    expect(breaker.getReason('pollinations')).toBeUndefined();
  });

  it('auto-resets an open circuit immediately when the user swaps credentials', () => {
    const breaker = new EndpointCircuitBreaker();
    breaker.trip('openrouter:key', 600_000, 'sk-old-bad-key', 'HTTP_401');

    expect(breaker.isOpen('openrouter:key', 'sk-old-bad-key')).toBe(true);
    // Changing to a fresh credential clears the stale breaker block automatically
    expect(breaker.isOpen('openrouter:key', 'sk-new-valid-key')).toBe(false);
    expect(breaker.isOpen('openrouter:key', 'sk-old-bad-key')).toBe(false);
  });

  it('supports resetting an individual slot or clearing all slots', () => {
    const breaker = new EndpointCircuitBreaker();
    breaker.trip('gemini', 300_000, 'AIza-old');
    breaker.trip('groq', 300_000, 'gsk-old');

    breaker.reset('gemini');
    expect(breaker.isOpen('gemini', 'AIza-old')).toBe(false);
    expect(breaker.isOpen('groq', 'gsk-old')).toBe(true);

    breaker.reset();
    expect(breaker.isOpen('groq', 'gsk-old')).toBe(false);
  });
});
