/**
 * Shared helpers for mock services. When the backend arrives, services call `http()` here
 * instead of `mockDb`, and nothing above the service layer changes.
 */

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = 'NotFoundError';
  }
}

/** Simulated network latency so loading states are real. */
export function latency(min = 150, max = 400): Promise<void> {
  return new Promise((r) => setTimeout(r, min + Math.random() * (max - min)));
}

export const CURRENT_USER = { name: 'Vikram Mehta', role: 'Owner' } as const;
