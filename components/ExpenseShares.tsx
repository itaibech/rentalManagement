'use client';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Group, Menu, Modal, NumberInput, Select, Stack, Text, TextInput } from '@mantine/core';
import { PendingFiles, uploadFiles } from '@/components/Attachments';
import { BankDetails } from '@/components/MonthSummary';
import { shortDate } from '@/components/EntityPage';
import { expenseShares, fractionLabel, type Member, type SharePayment } from '@/lib/balance';
import { ils, supabase, type Row } from '@/lib/supabase';

// Paying your share of an expense straight to whoever paid it = a transfer linked to the expense (expense_id).
const today = () => new Date().toISOString().slice(0, 10);
const METHODS = ['העברה בנקאית', 'ביט', 'פייבוקס', 'מזומן'];
type Expense = Row & { amount: number; paid_by: number; for_members?: number[] | null; description?: string };
const asExpense = (r: Row) => ({ ...r, id: Number(r.id), amount: Number(r.amount), paid_by: Number(r.paid_by), for_members: (r.for_members as number[] | null) ?? null }) as Expense;
const nameIn = (members: Row[], id: unknown) => String(members.find((m) => m.id === id)?.name ?? '');

/** Direct payments toward expenses (transfers with expense_id). */
export function useSharePayments() {
  const [payments, setPayments] = useState<SharePayment[]>([]);
  const load = useCallback(() => {
    supabase.from('transfers').select('from_member, to_member, amount, expense_id').not('expense_id', 'is', null)
      .then(({ data }) => setPayments(((data ?? []) as Record<string, unknown>[]).map((t) => ({ from_member: Number(t.from_member), to_member: Number(t.to_member), amount: Number(t.amount), expense_id: Number(t.expense_id) }))));
  }, []);
  useEffect(load, [load]);
  return { payments, load };
}

/** Recent open expenses to pay toward or merge into. */
export function useOpenExpenses(enabled: boolean, except?: number) {
  const [rows, setRows] = useState<Expense[]>([]);
  useEffect(() => {
    if (!enabled) return;
    supabase.from('expenses').select('*').eq('settled', false).order('date', { ascending: false }).limit(60)
      .then(({ data }) => setRows(((data ?? []) as Row[]).filter((r) => r.id !== except).map(asExpense)));
  }, [enabled, except]);
  return rows;
}

export const expenseLabel = (e: Expense, members: Row[]) => `${shortDate(e.date)} · ${e.description} · ${ils(e.amount)} · שילם/ה ${nameIn(members, e.paid_by)}`;

/** Who owes what of this expense and who already paid it. */
export function SharesCell({ row, members, payments }: { row: Row; members: Row[]; payments: SharePayment[] }) {
  if (!members.length) return null;
  if (row.settled) return <Text size="xs" c="dimmed">הוסדר בהתחשבנות</Text>;
  const shares = expenseShares(asExpense(row), members as unknown as Member[], payments);
  return (
    <Group gap={4} maw={340}>{shares.map((s) => {
      const who = `${nameIn(members, s.member)} ${fractionLabel(s.fraction)}`;
      if (s.payer) return <Badge key={s.member} variant="light" color="gray" radius="sm">{who} · שילם/ה</Badge>;
      if (s.paid >= s.due - 0.5) return <Badge key={s.member} variant="light" color="green" radius="sm">✓ {who} {ils(s.due)}</Badge>;
      if (s.paid > 0) return <Badge key={s.member} variant="light" color="yellow" radius="sm">{who} {ils(s.paid)} מתוך {ils(s.due)}</Badge>;
      return <Badge key={s.member} variant="outline" color="gray" radius="sm" title="ייסגר בהתחשבנות הבאה ב״מי חייב למי״, או בתשלום ישיר">{who} {ils(s.due)} פתוח</Badge>;
    })}</Group>
  );
}

/** Row menu: pay a share now, or merge a duplicate special payment into another expense. */
export function ExpenseActions({ row, members, payments, onDone }: { row: Row; members: Row[]; payments: SharePayment[]; onDone: () => void }) {
  const [open, setOpen] = useState<'pay' | 'merge' | null>(null);
  const e = asExpense(row);
  const mergeable = e.for_members?.length === 1 && e.for_members[0] !== e.paid_by;
  if (row.settled) return null;
  const close = (saved: boolean) => { setOpen(null); if (saved) onDone(); };
  return <>
    <Menu>
      <Menu.Target><Button size="compact-xs" variant="subtle">תשלום / איחוד</Button></Menu.Target>
      <Menu.Dropdown>
        <Menu.Item onClick={() => setOpen('pay')}>רישום תשלום חלק בהוצאה</Menu.Item>
        <Menu.Item onClick={() => setOpen('merge')} disabled={!mergeable} title={mergeable ? undefined : 'רק תשלום מיוחד עבור שותף אחד'}>איחוד עם הוצאה אחרת</Menu.Item>
      </Menu.Dropdown>
    </Menu>
    {open === 'pay' && <PayShareDialog e={e} members={members} payments={payments} onClose={close} />}
    {open === 'merge' && <MergeDialog e={e} members={members} onClose={close} />}
  </>;
}

/** Insert the share payment and its proof; returns an error message or ''. */
export async function saveSharePayment(e: Expense, f: { member: string; amount: number; date: string; method: string; note: string }, files: File[]) {
  const { data, error } = await supabase.from('transfers').insert({ from_member: Number(f.member), to_member: e.paid_by, amount: f.amount, date: f.date,
    method: f.method, note: f.note || `חלק בהוצאה: ${e.description}`, expense_id: e.id }).select('id').single();
  if (error) return `השמירה נכשלה: ${error.message}`;
  const err = files.length ? await uploadFiles(files, { transfer_id: Number(data.id) }) : '';
  return err ? `נשמר, אבל ${err}` : '';
}

function PayShareDialog({ e, members, payments, onClose }: { e: Expense; members: Row[]; payments: SharePayment[]; onClose: (saved: boolean) => void }) {
  const open = expenseShares(e, members as unknown as Member[], payments).filter((s) => !s.payer && s.due - s.paid > 0.5);
  const left = (id: string) => { const s = open.find((x) => String(x.member) === id); return s ? Math.round((s.due - s.paid) * 100) / 100 : ''; };
  const first = open[0] ? String(open[0].member) : '';
  const [f, setF] = useState({ member: first, amount: left(first) as number | '', date: today(), method: METHODS[0], note: '' });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    if (!f.member || !(Number(f.amount) > 0)) return setError('חסר למילוי: מי משלם וסכום');
    setBusy(true); const err = await saveSharePayment(e, { ...f, amount: Number(f.amount) }, files); setBusy(false);
    if (err) setError(err); else onClose(true);
  };
  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={600}>תשלום חלק ב: {e.description}</Text>}>
      <form onSubmit={(ev) => { ev.preventDefault(); save(); }}><Stack>
        <Text size="sm" c="dimmed">הכסף עובר ישירות ל{nameIn(members, e.paid_by)}, ששילם/ה {ils(e.amount)}. נרשם כהעברה ומוצג בעמודת החלוקה.</Text>
        {!open.length && <Alert color="green">כל החלקים כבר שולמו.</Alert>}
        <Select label="מי משלם" required data={open.map((s) => ({ value: String(s.member), label: `${nameIn(members, s.member)} (${fractionLabel(s.fraction)}, נותר ${ils(s.due - s.paid)})` }))}
          value={f.member || null} onChange={(v) => setF({ ...f, member: v ?? '', amount: left(v ?? '') })} />
        <BankDetails id={e.paid_by} />
        <NumberInput label="סכום" required prefix="₪ " thousandSeparator decimalScale={2} min={0} inputMode="decimal" value={f.amount} onChange={(v) => setF({ ...f, amount: v === '' ? '' : Number(v) })} />
        <TextInput type="date" label="תאריך ההעברה" value={f.date} onChange={(ev) => setF({ ...f, date: ev.currentTarget.value || today() })} />
        <Select label="אמצעי" data={METHODS} value={f.method} onChange={(v) => setF({ ...f, method: v ?? METHODS[0] })} allowDeselect={false} />
        <TextInput label="הערה" placeholder="למשל: מקדמה" value={f.note} onChange={(ev) => setF({ ...f, note: ev.currentTarget.value })} />
        <Stack gap={4}><Text size="sm" fw={500}>אסמכתא</Text><PendingFiles files={files} setFiles={setFiles} /></Stack>
        {error && <Alert color="red">{error}</Alert>}
        <Button type="submit" loading={busy} disabled={!open.length}>שמירת התשלום</Button>
      </Stack></form>
    </Modal>
  );
}

function MergeDialog({ e, members, onClose }: { e: Expense; members: Row[]; onClose: (saved: boolean) => void }) {
  const candidates = useOpenExpenses(true, e.id);
  const to = e.for_members?.[0];
  const [target, setTarget] = useState<string | null>(null);
  const chosen = candidates.find((c) => String(c.id) === target) ?? candidates.find((c) => c.paid_by === to);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const merge = async () => {
    if (!chosen) return setError('בחרו הוצאה');
    setBusy(true); const { error: err } = await supabase.rpc('merge_expense', { src: e.id, target: chosen.id }); setBusy(false);
    if (err) setError(`האיחוד נכשל: ${err.message}`); else onClose(true);
  };
  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={600}>איחוד עם הוצאה אחרת</Text>}>
      <Stack>
        <Text size="sm">״{e.description}״ ({ils(e.amount)}) יהפוך לתשלום של {nameIn(members, e.paid_by)} ל{nameIn(members, to)} על חשבון ההוצאה שתבחרו.</Text>
        <Select label="ההוצאה שאליה התשלום שייך" searchable data={candidates.map((c) => ({ value: String(c.id), label: expenseLabel(c, members) }))}
          value={chosen ? String(chosen.id) : null} onChange={setTarget} nothingFoundMessage="אין הוצאות פתוחות" />
        {chosen && chosen.paid_by !== to && <Alert color="yellow">שימו לב: את ההוצאה הזו שילם/ה {nameIn(members, chosen.paid_by)}, והתשלום הועבר ל{nameIn(members, to)}.</Alert>}
        <Alert color="blue" variant="light">השורה הכפולה תימחק מההוצאות, הקבלות שלה יעברו לתשלום, והיתרות ב״מי חייב למי״ לא ישתנו.</Alert>
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end"><Button variant="default" onClick={() => onClose(false)}>ביטול</Button><Button loading={busy} onClick={merge} disabled={!chosen}>איחוד</Button></Group>
      </Stack>
    </Modal>
  );
}
