import type { CurrencyCode } from "../state/state.ts";

/** custom 的单位写在钱包名里（如“随身现金（英镑）”），这里不另加。 */
const CURRENCY_UNITS: Readonly<Record<CurrencyCode, string>> = {
  JPY: " 日元",
  USD: " 美元",
  custom: "",
};

export function formatMoney(amount: number, currency: CurrencyCode): string {
  return `${amount.toLocaleString()}${CURRENCY_UNITS[currency]}`;
}
