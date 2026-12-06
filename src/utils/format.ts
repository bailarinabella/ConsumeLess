export function formatCurrency(amount: number): string {
  return '$' + Math.round(amount).toLocaleString('es-MX');
}

export function formatShortDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('es-MX', {
    day: 'numeric',
    month: 'short',
  });
}

export function formatFullDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function toInputDateString(timestamp: number): string {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysRemaining(targetTimestamp: number, refNow = Date.now()): number {
  return Math.ceil((targetTimestamp - refNow) / 86_400_000);
}
