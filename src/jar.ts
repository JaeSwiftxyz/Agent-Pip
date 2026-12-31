import { fingerprint } from './store.ts';

/** `amount` is what was in the jar when it was last filled. `carryOn` means the user let him go on although it is nearly empty. */
export type Budget = { amount: number; left: number; carryOn?: boolean };
/** Whose credit it is, as a fingerprint of the key, and the highest it was on each day. */
export type CreditHistory = { key: string; highest: Record<string, number> };

/** Whether Pip stops and asks. An empty jar has to be filled first. */
export const isLow = (budget: Budget | null) => Boolean(budget) && (budget!.left <= 0 || (!budget!.carryOn && budget!.left <= budget!.amount * 0.1));

export function changeBudget(budget: Budget | null, action: unknown, amount: unknown): Budget | null {
  if (action === 'remove') return null;
  if (action === 'carry-on') {
    if (!budget || budget.left <= 0) throw new Error('The jar is empty. Put something in it first.');
    return { ...budget, carryOn: true };
  }
  if (action !== 'set' && action !== 'add') throw new Error('There is nothing like that to do with a budget.');
  if (typeof amount !== 'number' || !(amount >= 0.01 && amount <= 100_000)) throw new Error('Type an amount from $0.01 to $100,000.');
  const left = action === 'add' && budget ? budget.left + amount : amount;
  return { amount: left, left };
}

/** Remembers today's highest balance, forgetting days over a month old and any other account's. */
export function noteCredit(history: CreditHistory | null, key: string, now: number, date = new Date()): CreditHistory {
  const mine = fingerprint(key).slice(0, 12), day = (time: number) => new Date(time).toISOString().slice(0, 10), today = day(date.getTime()), oldest = day(date.getTime() - 30 * 86_400_000);
  const highest = Object.fromEntries(Object.entries(history?.key === mine ? history.highest : {}).filter(([then]) => then >= oldest));
  return { key: mine, highest: { ...highest, [today]: Math.max(now, highest[today] ?? 0) } };
}

/** How full the jar looks, from 0 to 1. A budget of $50 or more fills it; without one, it is full at the highest balance of the last 30 days. */
export function jarFill(budget: Budget | null, credit: { now: number; full: number } | null) {
  const share = budget ? budget.left / Math.max(budget.amount, 50) : credit && credit.full > 0 ? credit.now / credit.full : 0;
  return Math.min(1, Math.max(0, share));
}
