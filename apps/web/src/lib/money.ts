/** Money travels as whole paisa. Shown as "Rs. 12,450"; paisa appear only when there are any. */
export function formatMoney(paisa: number | null | undefined): string {
  if (paisa == null || !Number.isFinite(paisa)) return 'Rs. —';
  const negative = paisa < 0;
  const abs = Math.abs(Math.trunc(paisa));
  const rupees = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const rest = abs % 100;
  return `${negative ? '− ' : ''}Rs. ${rupees}${rest ? `.${rest.toString().padStart(2, '0')}` : ''}`;
}
