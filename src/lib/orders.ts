import type { OrderStatus } from '@/types';

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Awaiting payment',
  paid: 'Paid — to fulfil',
  failed: 'Payment failed',
  canceled: 'Cancelled',
  expired: 'Expired',
  shipped: 'Shipped',
  completed: 'Completed',
};

/** Extra badge class per status (badge-live = green). */
export const STATUS_BADGE: Record<OrderStatus, string> = {
  pending: 'badge-pending',
  paid: 'badge-live',
  failed: 'badge-muted',
  canceled: 'badge-muted',
  expired: 'badge-muted',
  shipped: 'badge-shipped',
  completed: '',
};

const METHODS: Record<string, string> = {
  ideal: 'iDEAL', card: 'Card', bancontact: 'Bancontact', paypal: 'PayPal', apple_pay: 'Apple Pay',
  google_pay: 'Google Pay', klarna: 'Klarna', link: 'Link', sepa_debit: 'SEPA Direct Debit',
  // Mollie's names
  creditcard: 'Card', applepay: 'Apple Pay', googlepay: 'Google Pay', banktransfer: 'Bank transfer',
  directdebit: 'SEPA Direct Debit', klarnapaylater: 'Klarna', riverty: 'Riverty', in3: 'iDEAL in3',
};

export function paymentMethodLabel(m: string | null): string {
  return m ? METHODS[m] ?? m : '—';
}
