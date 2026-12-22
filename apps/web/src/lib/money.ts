/** Money travels as whole paisa. Shown as "Rs. 12,450"; paisa appear only when there are any. */
export function formatMoney(paisa: number | null | undefined): string {
  if (paisa == null || !Number.isFinite(paisa)) return 'Rs. —';
  const negative = paisa < 0;
  const abs = Math.abs(Math.trunc(paisa));
  const rupees = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const rest = abs % 100;
  return `${negative ? '− ' : ''}Rs. ${rupees}${rest ? `.${rest.toString().padStart(2, '0')}` : ''}`;
}

/**
 * Rupees as typed ("1500", "1,500" or "1500.50") to whole paisa; null when it is not an amount.
 * Works on the digits, so no floating-point rounding is involved.
 */
export function parseRupees(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [r, p = ''] = t.split('.');
  return Number(r) * 100 + Number(p.padEnd(2, '0'));
}

/** Paisa to the text an amount field holds ("1500" or "1500.50"). */
export function rupeesText(paisa: number | null | undefined): string {
  if (paisa == null) return '';
  const rest = Math.abs(paisa) % 100;
  return `${Math.trunc(paisa / 100)}${rest ? `.${rest.toString().padStart(2, '0')}` : ''}`;
}

/** Adds thousands separators to an amount typed in rupees, leaving any paisa as typed. */
export function groupRupees(text: string): string {
  const [r = '', p] = text.trim().replace(/,/g, '').split('.');
  const grouped = r.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return p === undefined ? grouped : `${grouped}.${p}`;
}
