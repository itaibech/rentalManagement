export interface Member { id: number; name: string; share: number }
export interface Money { amount: number }
export interface Expense extends Money { paid_by: number; for_members?: number[] | null }
export interface Rent extends Money { deposited_to: number }
export interface Transfer extends Money { from_member: number; to_member: number }

// Each member is entitled to share × (rent − expenses). What they actually hold is
// rent deposited to them − expenses they paid + transfers in − transfers out.
// Balance = entitled − held: positive means the others owe this member.
export function balances(members: Member[], expenses: Expense[], rents: Rent[], transfers: Transfer[]): Map<number, number> {
  const held = new Map(members.map((m) => [m.id, 0]));
  const add = (id: number, v: number) => held.set(id, (held.get(id) ?? 0) + v);
  for (const r of rents) add(r.deposited_to, Number(r.amount));
  const own = new Map<number, number>(); // special payments: paid for specific partners only
  const owe = (id: number, v: number) => own.set(id, (own.get(id) ?? 0) + v);
  for (const e of expenses) {
    if (!e.for_members?.length) { add(e.paid_by, -Number(e.amount)); continue; }
    const group = members.filter((m) => e.for_members!.includes(m.id));
    const total = group.reduce((s, m) => s + Number(m.share), 0);
    owe(e.paid_by, Number(e.amount));
    for (const m of group) owe(m.id, -Number(e.amount) * Number(m.share) / total);
  }
  for (const t of transfers) { add(t.from_member, -Number(t.amount)); add(t.to_member, Number(t.amount)); }
  const net = [...held.values()].reduce((a, b) => a + b, 0);
  return new Map(members.map((m) => [m.id, round(Number(m.share) * net - (held.get(m.id) ?? 0) + (own.get(m.id) ?? 0))]));
}

export interface Settlement { from: number; to: number; amount: number }

// Greedy: biggest debtor pays biggest creditor until everyone is within 1 ₪.
export function settle(bal: Map<number, number>): Settlement[] {
  const debtors = [...bal].filter(([, v]) => v < -0.5).map(([id, v]) => ({ id, v: -v }));
  const creditors = [...bal].filter(([, v]) => v > 0.5).map(([id, v]) => ({ id, v }));
  const out: Settlement[] = [];
  while (debtors.length && creditors.length) {
    debtors.sort((a, b) => b.v - a.v); creditors.sort((a, b) => b.v - a.v);
    const d = debtors[0], c = creditors[0], amount = Math.min(d.v, c.v);
    out.push({ from: d.id, to: c.id, amount: round(amount) });
    d.v -= amount; c.v -= amount;
    if (d.v < 0.5) debtors.shift();
    if (c.v < 0.5) creditors.shift();
  }
  return out;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Rent for month YYYY-MM is passed on by the 10th of the following month. */
export const transferDue = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 10)).toISOString().slice(0, 10);
};

export interface ShareStatus { member: number; fraction: number; due: number; paid: number; payer: boolean }
export interface SharePayment extends Transfer { expense_id: number | null }

/** Each partner's part of one expense and what they already paid toward it directly to the payer. */
export function expenseShares(e: Expense & { id: number }, members: Member[], payments: SharePayment[]): ShareStatus[] {
  const group = e.for_members?.length ? members.filter((m) => e.for_members!.includes(m.id)) : members;
  const total = group.reduce((s, m) => s + Number(m.share), 0);
  return group.map((m) => {
    const fraction = Number(m.share) / total;
    const paid = payments.filter((p) => p.expense_id === e.id && p.from_member === m.id).reduce((s, p) => s + Number(p.amount), 0);
    return { member: m.id, fraction, due: round(Number(e.amount) * fraction), paid: round(paid), payer: m.id === e.paid_by };
  });
}

/** ½, ⅙, ⅓… for display; falls back to a percentage. */
export function fractionLabel(x: number): string {
  const known: [number, string][] = [[1, 'הכול'], [1 / 2, '½'], [1 / 3, '⅓'], [2 / 3, '⅔'], [1 / 4, '¼'], [3 / 4, '¾'], [1 / 6, '⅙'], [5 / 6, '⅚']];
  return known.find(([v]) => Math.abs(v - x) < 0.005)?.[1] ?? `${Math.round(x * 100)}%`;
}
