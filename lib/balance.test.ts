import { describe, expect, it, test } from 'vitest';
import { balances, expenseShares, fractionLabel, settle, transferDue } from './balance';

const members = [
  { id: 1, name: 'איתי', share: 1 / 6 }, { id: 2, name: 'עופר', share: 1 / 6 },
  { id: 3, name: 'איה', share: 1 / 6 }, { id: 4, name: 'לינה', share: 0.5 },
];

test('rent deposited to one member is split by shares', () => {
  const b = balances(members, [], [{ amount: 4200, deposited_to: 1 }], []);
  expect([...b.values()]).toEqual([700 - 4200, 700, 700, 2100]);
  expect(settle(b)).toEqual([{ from: 1, to: 4, amount: 2100 }, { from: 1, to: 2, amount: 700 }, { from: 1, to: 3, amount: 700 }]);
});

test('expense paid by one member is owed back by the others (matches the Excel)', () => {
  const b = balances(members, [{ amount: 1070, paid_by: 1 }], [], []);
  expect(b.get(2)).toBeCloseTo(-178.33); expect(b.get(4)).toBe(-535); expect(b.get(1)).toBeCloseTo(891.67);
});

test('recorded transfers zero the balance', () => {
  const rents = [{ amount: 4200, deposited_to: 1 }];
  const transfers = settle(balances(members, [], rents, [])).map((s) => ({ from_member: s.from, to_member: s.to, amount: s.amount }));
  expect([...balances(members, [], rents, transfers).values()].every((v) => Math.abs(v) < 0.01)).toBe(true);
});

test('monthly rent: every depositor passes money to Lina (Excel pattern)', () => {
  const rents = [{ amount: 3600, deposited_to: 2 }, { amount: 4200, deposited_to: 1 }, { amount: 4800, deposited_to: 3 }, { amount: 4000, deposited_to: 2 }];
  const s = settle(balances(members, [], rents, []));
  expect(s.every((x) => x.to === 4)).toBe(true);
  expect(s.reduce((a, x) => a + x.amount, 0)).toBeCloseTo(8300, 1); // agorot rounding across three thirds
});

test('open expense is spread by share and credited to whoever paid it', () => {
  const rents = [{ amount: 16800, deposited_to: 2 }];
  const b = balances(members, [{ amount: 400, paid_by: 4 }], rents, []);
  // Lina paid 400: she is owed half of (16800 - 400) plus her 400 back.
  expect(b.get(4)).toBeCloseTo(8200 + 400);
});

test('transfer is due on the 10th of the next month', () => {
  expect(transferDue('2026-11')).toBe('2026-12-10');
  expect(transferDue('2026-12')).toBe('2027-01-10');
});

test('special payment for one partner is owed back by that partner only', () => {
  const b = balances(members, [{ amount: 300, paid_by: 1, for_members: [4] }], [], []);
  expect([...b.values()]).toEqual([300, 0, 0, -300]);
  expect(settle(b)).toEqual([{ from: 4, to: 1, amount: 300 }]);
});

test('special payment for two partners is split by their shares', () => {
  const b = balances(members, [{ amount: 400, paid_by: 2, for_members: [1, 4] }], [], []);
  expect(b.get(1)).toBe(-100); expect(b.get(4)).toBe(-300); expect(b.get(2)).toBe(400);
});

describe('expenseShares', () => {
  const m = [{ id: 1, name: 'איתי', share: 1 / 6 }, { id: 2, name: 'עופר', share: 1 / 6 }, { id: 3, name: 'איה', share: 1 / 6 }, { id: 4, name: 'לינה', share: 0.5 }];
  it('splits by share and counts direct payments toward the expense', () => {
    const s = expenseShares({ id: 9, amount: 5546, paid_by: 2 }, m, [{ expense_id: 9, from_member: 4, to_member: 2, amount: 2773 }, { expense_id: 8, from_member: 1, to_member: 2, amount: 50 }]);
    expect(s.find((x) => x.member === 4)).toMatchObject({ due: 2773, paid: 2773, payer: false });
    expect(s.find((x) => x.member === 1)).toMatchObject({ due: 924.33, paid: 0 });
    expect(s.find((x) => x.member === 2)?.payer).toBe(true);
    expect(fractionLabel(s[3].fraction)).toBe('½');
    expect(fractionLabel(s[0].fraction)).toBe('⅙');
  });
  it('a targeted expense splits only among the chosen partners', () => {
    expect(expenseShares({ id: 1, amount: 100, paid_by: 1, for_members: [2, 3] }, m, []).map((x) => x.due)).toEqual([50, 50]);
  });
});

test('merging a special payment into a transfer keeps every balance the same', () => {
  const shared = { amount: 5546, paid_by: 2 };
  const asExpense = balances(members, [shared, { amount: 2773, paid_by: 4, for_members: [2] }], [], []);
  const asTransfer = balances(members, [shared], [], [{ from_member: 4, to_member: 2, amount: 2773 }]);
  expect([...asTransfer]).toEqual([...asExpense]);
});
