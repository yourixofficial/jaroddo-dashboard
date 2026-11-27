const euro = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function formatPrice(value: number | null): string {
  return value === null ? '—' : euro.format(value);
}

export function formatDate(iso: string): string {
  return date.format(new Date(iso));
}

/** "S, M , L," → ["S", "M", "L"] */
export function parseList(input: string): string[] {
  return input.split(',').map((s) => s.trim()).filter(Boolean);
}

/** Accepts "480", "480,00", "€ 1.250,50" → number, or null when empty. NaN when invalid. */
export function parsePrice(input: string): number | null {
  const cleaned = input.replace(/[€\s]/g, '');
  if (!cleaned) return null;
  // Dutch style: dots for thousands, comma for decimals.
  const normalised = cleaned.includes(',') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned;
  return Number(normalised);
}

/** Pulls a readable message out of anything thrown by supabase-js or our own code. */
export function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) return String(err.message);
  return 'Something went wrong. Please try again.';
}

const dateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}
