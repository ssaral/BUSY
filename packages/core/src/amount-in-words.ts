/** Amounts in words, the Indian way: lakh and crore. */
import type { Paise } from "./money.ts";

const SMALL =
  "Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen".split(
    " ",
  );
const TENS = "Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety".split(" ");
const SCALES = [
  [10_000_000, "Crore"],
  [100_000, "Lakh"],
  [1_000, "Thousand"],
  [100, "Hundred"],
] as const;

function numberInWords(value: number): string {
  if (value < 20) return SMALL[value] ?? "";
  if (value < 100) {
    const tens = TENS[Math.floor(value / 10) - 2] ?? "";
    return value % 10 === 0 ? tens : `${tens} ${SMALL[value % 10]}`;
  }
  for (const [size, name] of SCALES) {
    if (value < size) continue;
    const rest = value % size;
    const head = `${numberInWords(Math.floor(value / size))} ${name}`;
    return rest === 0 ? head : `${head} ${numberInWords(rest)}`;
  }
  return "";
}

/** Writes ₹1,05,020.50 as "Rupees One Lakh Five Thousand Twenty and Fifty Paise Only". */
export function amountInWords(amount: Paise): string {
  const size = Math.abs(amount);
  const paise = size % 100;
  const rupees = `Rupees ${numberInWords(Math.floor(size / 100))}`;
  const words = paise === 0 ? rupees : `${rupees} and ${numberInWords(paise)} Paise`;
  return `${amount < 0 ? "Minus " : ""}${words} Only`;
}
