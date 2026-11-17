interface CooldownEntry {
  until: number;
  credential?: string;
  reason?: string;
}

/**
 * Lightweight keyed cooldown / circuit-breaker registry replacing scattered per-provider
 * cooldown flags. Automatically clears entries on expiry or credential rotation.
 */
export class EndpointCircuitBreaker {
  private readonly entries = new Map<string, CooldownEntry>();

  public isOpen(slot: string, credential?: string): boolean {
    const entry = this.entries.get(slot);
    if (!entry) return false;

    if (credential !== undefined && entry.credential !== credential) {
      this.entries.delete(slot);
      return false;
    }

    if (Date.now() >= entry.until) {
      this.entries.delete(slot);
      return false;
    }

    return true;
  }

  public trip(slot: string, durationMs: number, credential?: string, reason?: string): void {
    this.entries.set(slot, {
      until: Date.now() + Math.max(0, durationMs),
      credential,
      reason
    });
  }

  public getReason(slot: string, credential?: string): string | undefined {
    if (!this.isOpen(slot, credential)) {
      return undefined;
    }
    return this.entries.get(slot)?.reason;
  }

  public reset(slot?: string): void {
    if (slot) {
      this.entries.delete(slot);
    } else {
      this.entries.clear();
    }
  }
}
