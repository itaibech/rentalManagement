'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Anchor, Badge, Box, Button, Card, Group, Menu, Modal, MultiSelect, NumberInput, Select, SimpleGrid, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core';
import { nameOf, shortDate, useLookups } from '@/components/EntityPage';
import { expenseLabel, saveSharePayment, useOpenExpenses } from '@/components/ExpenseShares';
import { AttachmentsButton } from '@/components/Attachments';
import { recordMonth, TransferDialog } from '@/components/MonthSummary';
import { balances, settle, transferDue, type Member, type Settlement } from '@/lib/balance';
import { heDate } from '@/lib/contracts';
import { ils, supabase, type Row } from '@/lib/supabase';

const day = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const addMonth = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7); };
const monthStart = () => new Date().toISOString().slice(0, 7) + '-01';

interface Data { bal: Map<number, number>; tasks: Row[]; rentThisMonth: number; openExpenses: number; due: string; done: Row[]; open: number; nextMonth: string; drafts: Row[]; policies: Row[] }

function useDashboard(members: Row[]) {
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(async () => {
    const open = (t: string) => supabase.from(t).select('*').eq('settled', false);
    const [e, r, t, k, m] = await Promise.all([open('expenses'), open('rent_payments'), open('transfers'),
      supabase.from('tasks').select('*').eq('done', false).lte('due_date', day(60)).order('due_date'),
      supabase.from('rent_payments').select('amount').eq('month', monthStart())]);
    const last = await supabase.from('rent_payments').select('month').order('month', { ascending: false }).limit(1);
    const drafts = await supabase.from('contracts').select('id, apartment_id, end_date').eq('status', 'טיוטה');
    const pol = await supabase.from('insurance').select('id, apartment_id, end_date').order('end_date', { ascending: false });
    setData({
      bal: balances(members as unknown as Member[], e.data ?? [], r.data ?? [], t.data ?? []),
      tasks: (k.data ?? []) as Row[],
      rentThisMonth: (m.data ?? []).reduce((s, x) => s + Number(x.amount), 0),
      openExpenses: (e.data ?? []).reduce((s, x) => s + Number(x.amount), 0),
      // Latest open rent month decides the deadline (November rent → 10 December).
      due: transferDue(String((r.data ?? []).map((x) => x.month).sort().pop() ?? monthStart()).slice(0, 7)),
      drafts: (drafts.data ?? []) as Row[],
      // Latest policy per apartment, only when it ends within 60 days.
      policies: ((pol.data ?? []) as Row[]).filter((x, i, all) => all.findIndex((y) => y.apartment_id === x.apartment_id) === i && String(x.end_date) <= day(60)),
      open: (e.data ?? []).length + (r.data ?? []).length + (t.data ?? []).length,
      nextMonth: last.data?.[0] ? addMonth(String(last.data[0].month).slice(0, 7)) : monthStart().slice(0, 7),
      done: ((t.data ?? []) as Row[]).sort((a, b) => String(b.date).localeCompare(String(a.date))),
    });
  }, [members]);
  useEffect(() => { if (members.length) load(); }, [members, load]);
  return { data, load };
}

export default function Dashboard() {
  const { members, apartments } = useLookups();
  const { data, load } = useDashboard(members);
  const name = (id: number) => String(members.find((m) => m.id === id)?.name ?? '');
  const expected = apartments.reduce((s, a) => s + Number(a.rent ?? 0), 0);
  const ending = apartments.filter((a) => a.contract_end && String(a.contract_end) <= day(90));
  if (!data) return <Stack><Skeleton h={40} w={240} /><Skeleton h={220} /><Skeleton h={120} /></Stack>;
  return (
    <Stack gap="lg">
      <Title order={2}>מי חייב למי</Title>
      <BalanceBoard members={members} bal={data.bal} />
      {data.open ? <Settlements list={settle(data.bal)} due={data.due} name={name} onDone={load} /> : <NextMonth month={data.nextMonth} onDone={load} />}
      <SpecialPayment members={members} onDone={load} />
      <DoneTransfers rows={data.done} name={name} />
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <Card>
          <Text c="dimmed" size="sm">שכר דירה שנרשם החודש</Text>
          <Text size="xl" fw={600} style={{ fontVariantNumeric: 'tabular-nums' }}>{ils(data.rentThisMonth)} <Text span c="dimmed" size="sm">מתוך {ils(expected)}</Text></Text>
          {data.rentThisMonth < expected && <Anchor component={Link} href="/income/" size="sm">לרישום שכר הדירה של החודש</Anchor>}
        </Card>
        <Card>
          <Text c="dimmed" size="sm">הוצאות פתוחות (לפני התחשבנות)</Text>
          <Text size="xl" fw={600} style={{ fontVariantNumeric: 'tabular-nums' }}>{ils(data.openExpenses)}</Text>
          <Anchor component={Link} href="/expenses/" size="sm">לכל ההוצאות</Anchor>
        </Card>
      </SimpleGrid>
      <Upcoming tasks={data.tasks} ending={ending} drafts={data.drafts} policies={data.policies} apartments={apartments} onDone={load} />
    </Stack>
  );
}

// Diverging bar per partner: green grows toward the start (gets money back), red toward the end (owes).
function BalanceBoard({ members, bal }: { members: Row[]; bal: Map<number, number> }) {
  const max = Math.max(1, ...[...bal.values()].map(Math.abs));
  return (
    <Card>
      <Stack gap="md">
        {members.map((m) => {
          const v = bal.get(m.id) ?? 0, pct = (Math.abs(v) / max) * 50, even = Math.abs(v) < 1;
          return (
            <Group key={m.id} wrap="nowrap" gap="md">
              <Box w={{ base: 48, xs: 64 }}><Text fw={600}>{String(m.name)}</Text><Text size="xs" c="dimmed">{Math.round(Number(m.share) * 100)}%</Text></Box>
              <Box pos="relative" h={14} style={{ flex: 1, borderRadius: 7, background: 'var(--mantine-color-default-hover)' }} aria-hidden>
                <Box pos="absolute" top={-3} bottom={-3} left="50%" w={2} bg="var(--mantine-color-default-border)" />
                {!even && <Box pos="absolute" top={0} bottom={0} style={{ borderRadius: 7, width: `${pct}%`,
                  insetInlineStart: v > 0 ? `${50 - pct}%` : '50%', background: `var(--mantine-color-${v > 0 ? 'green' : 'red'}-6)` }} />}
              </Box>
              <Box w={{ base: 96, xs: 130 }} ta="end">
                <Text fw={600} c={even ? 'dimmed' : v > 0 ? 'green.7' : 'red.7'} style={{ fontVariantNumeric: 'tabular-nums' }}>{even ? 'מאוזן' : ils(Math.abs(v))}</Text>
                {!even && <Text size="xs" c="dimmed">{v > 0 ? 'מקבל/ת בחזרה' : 'צריך/ה להעביר'}</Text>}
              </Box>
            </Group>
          );
        })}
      </Stack>
    </Card>
  );
}

function Settlements({ list, due, name, onDone }: { list: Settlement[]; due: string; name: (id: number) => string; onDone: () => void }) {
  const [open, setOpen] = useState<Settlement | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const close = async () => {
    await Promise.all(['expenses', 'rent_payments', 'transfers'].map((t) => supabase.from(t).update({ settled: true }).eq('settled', false)));
    setConfirmClose(false); onDone();
  };
  if (list.length === 0) return (
    <Alert color="green" title="הכל מאוזן">
      <Group justify="space-between"><Text size="sm">אפשר לסגור את התקופה: כל הרשומות הפתוחות יסומנו כסגורות והיתרות יתחילו מאפס.</Text>
        {confirmClose ? <Button size="xs" color="green" onClick={close}>כן, לסגור תקופה</Button> : <Button size="xs" variant="white" onClick={() => setConfirmClose(true)}>סגירת תקופה</Button>}</Group>
    </Alert>
  );
  return (
    <Card>
      <Group justify="space-between" align="baseline" mb="sm"><Title order={4}>העברות שיאזנו את החשבון</Title>
        <Badge size="lg" variant="light" color={due < day(0) ? 'red' : 'sea'}>להעביר עד {heDate(due)}</Badge></Group>
      <Stack gap="xs">
        {list.map((s) => (
          <Group key={`${s.from}-${s.to}`} justify="space-between" gap="xs">
            <Text><b>{name(s.from)}</b> מעביר/ה ל<b>{name(s.to)}</b> <Text span fw={600} style={{ fontVariantNumeric: 'tabular-nums' }}>{ils(s.amount)}</Text></Text>
            <Button size="xs" variant="light" onClick={() => setOpen(s)}>סימון כהועבר</Button>
          </Group>
        ))}
      </Stack>
      {open && <TransferDialog s={open} name={name} onClose={(saved) => { setOpen(null); if (saved) onDone(); }} />}
    </Card>
  );
}

// Period closed: start the next month (record its rent; transfers then appear with their due date).
function NextMonth({ month, onDone }: { month: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const label = new Date(`${month}-01`).toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });
  const start = async () => { setBusy(true); const e = await recordMonth(month); setBusy(false); if (e) setError(`הרישום נכשל: ${e}`); else onDone(); };
  return (
    <Card>
      <Stack gap="xs">
        <Title order={4}>התקופה הקודמת נסגרה</Title>
        <Text size="sm">החודש הבא: {label}. רישום שכר הדירה של כל הדירות (לפי השכר ומי שמפקיד כרגע) יחשב מי מעביר למי, עם מועד העברה עד {heDate(transferDue(month))}.</Text>
        <Text size="sm" c="dimmed">צ׳ק שהופקד אצל מישהו אחר אפשר לתקן אחר כך בדף שכר דירה חודשי.</Text>
        {error && <Alert color="red">{error}</Alert>}
        <Button onClick={start} loading={busy} style={{ alignSelf: 'start' }}>רישום שכר הדירה של {label}</Button>
      </Stack>
    </Card>
  );
}

// Transfers already made in the open period, with the actual date.
function DoneTransfers({ rows, name }: { rows: Row[]; name: (id: number) => string }) {
  if (!rows.length) return null;
  return (
    <Card>
      <Group justify="space-between" mb="sm"><Title order={4}>העברות שבוצעו</Title><Anchor component={Link} href="/transfers/" size="sm">לכל ההעברות</Anchor></Group>
      <Stack gap="xs">{rows.map((t) => (
        <Group key={t.id} justify="space-between" gap="xs">
          <Text size="sm"><b>{name(Number(t.from_member))}</b> העביר/ה {t.caregiver ? <b>לקופת המטפלת</b> : <>ל<b>{name(Number(t.to_member))}</b></>} <Text span fw={600} style={{ fontVariantNumeric: 'tabular-nums' }}>{ils(Number(t.amount))}</Text></Text>
          <Group gap="xs"><Text size="sm" c="dimmed">{t.note ? `${t.note} · ` : ''}הועבר ב-{heDate(String(t.date))}</Text>
            <AttachmentsButton link="transfer_id" id={t.id} label="אסמכתא" /></Group>
        </Group>
      ))}</Stack>
    </Card>
  );
}

// Special payment: someone paid for one or more partners (e.g. Itai paid for Lina). Saved as an expense "הוצאות נוספות".
type SpecialForm = { description: string; amount: number | ''; paid_by: string | null; for_members: string[]; date: string };
async function saveSpecial(f: SpecialForm, linked?: Parameters<typeof saveSharePayment>[0]): Promise<string> {
  if (linked) return saveSharePayment(linked, { member: f.paid_by!, amount: Number(f.amount), date: f.date, method: 'העברה בנקאית', note: f.description }, []);
  const { error } = await supabase.from('expenses').insert({ date: f.date, description: f.description, amount: f.amount, paid_by: Number(f.paid_by),
    category: 'הוצאות נוספות', for_members: f.for_members.length ? f.for_members.map(Number) : null });
  return error?.message ?? '';
}

// A special payment either stands alone ("X paid for Y", an expense) or is a share of an existing expense
// (a transfer to whoever paid it, linked to the expense, so no duplicate line).
function SpecialPayment({ members, onDone }: { members: Row[]; onDone: () => void }) {
  const blank = { description: '', amount: '' as number | '', paid_by: null as string | null, for_members: [] as string[], date: day(0), expense: null as string | null };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(blank);
  const [error, setError] = useState('');
  const expenses = useOpenExpenses(open);
  const linked = expenses.find((e) => String(e.id) === f.expense);
  const opts = members.map((m) => ({ value: String(m.id), label: String(m.name) }));
  const save = async () => {
    const missing = [!linked && !f.description && 'על מה התשלום', !f.amount && 'סכום', !f.paid_by && 'מי שילם'].filter(Boolean);
    if (missing.length) return setError(`חסר למילוי: ${missing.join(', ')}`);
    if (linked && Number(f.paid_by) === linked.paid_by) return setError(`${nameOf(members, linked.paid_by)} שילם/ה את ההוצאה עצמה. בחרו מי מחזיר לו/לה.`);
    const err = await saveSpecial(f, linked);
    if (err) return setError(err);
    setOpen(false); setError(''); setF(blank); onDone();
  };
  return <>
    <Button variant="light" onClick={() => setOpen(true)} style={{ alignSelf: 'start' }}>רישום תשלום מיוחד</Button>
    <Modal opened={open} onClose={() => setOpen(false)} title={<Text fw={600}>תשלום מיוחד</Text>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}><Stack>
        <Select label="על חשבון הוצאה קיימת" description="למשל: לינה מחזירה לעופר את החצי שלה בתיקון. ריק = תשלום חדש" placeholder="תשלום חדש (לא קשור להוצאה)" clearable searchable
          data={expenses.map((e) => ({ value: String(e.id), label: expenseLabel(e, members) }))} value={f.expense} onChange={(v) => setF({ ...f, expense: v })} />
        <TextInput label={linked ? 'הערה' : 'על מה התשלום'} required={!linked} placeholder={linked ? 'למשל: מקדמה' : ''} value={f.description} onChange={(e) => setF({ ...f, description: e.currentTarget.value })} />
        <NumberInput label="סכום" required prefix="₪ " thousandSeparator decimalScale={2} min={0} inputMode="decimal" value={f.amount} onChange={(v) => setF({ ...f, amount: v === '' ? '' : Number(v) })} />
        <Select label={linked ? 'מי מחזיר/ה' : 'מי שילם'} required data={opts} value={f.paid_by} onChange={(v) => setF({ ...f, paid_by: v })} />
        {linked ? <Text size="sm" c="dimmed">הכסף עובר ל{nameOf(members, linked.paid_by)}, ששילם/ה את ההוצאה, ומוצג בעמודת ״חלוקה ותשלומים״ בדף ההוצאות.</Text>
          : <MultiSelect label="עבור מי" description="ריק = כל השותפים לפי החלק. אחרת רק מי שנבחר מחזיר בהתחשבנות הבאה" placeholder="כל השותפים" data={opts} value={f.for_members} onChange={(v) => setF({ ...f, for_members: v })} />}
        <TextInput type="date" label="תאריך" value={f.date} onChange={(e) => setF({ ...f, date: e.currentTarget.value || day(0) })} />
        {error && <Alert color="red">{error}</Alert>}
        <Button type="submit">שמירה</Button>
      </Stack></form>
    </Modal>
  </>;
}

// Snooze / hide is per browser (localStorage). ponytail: move to a DB column if partners need to share it.
const SNOOZE = 'rental.snooze';
const snoozed = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(SNOOZE) ?? '{}'); } catch { return {}; } };
const snooze = (key: string, until: string) => localStorage.setItem(SNOOZE, JSON.stringify({ ...snoozed(), [key]: until }));

function ReminderMenu({ actions }: { actions: { label: string; run: () => void | Promise<unknown> }[] }) {
  return (
    <Menu position="bottom-end">
      <Menu.Target><Button size="compact-xs" variant="subtle" color="gray" aria-label="אפשרויות לתזכורת">סגירה ▾</Button></Menu.Target>
      <Menu.Dropdown>{actions.map((x) => <Menu.Item key={x.label} onClick={() => x.run()}>{x.label}</Menu.Item>)}</Menu.Dropdown>
    </Menu>
  );
}

function Upcoming({ tasks, ending, drafts, policies, apartments, onDone }: { tasks: Row[]; ending: Row[]; drafts: Row[]; policies: Row[]; apartments: Row[]; onDone: () => void }) {
  const today = day(0);
  const [, rerender] = useState(0);
  const hidden = snoozed(), visible = (key: string) => !hidden[key] || hidden[key] <= today;
  const later = (key: string) => [
    { label: 'להזכיר בעוד שבוע', run: () => { snooze(key, day(7)); rerender((n) => n + 1); } },
    { label: 'להזכיר בעוד חודש', run: () => { snooze(key, day(30)); rerender((n) => n + 1); } },
  ];
  const signed = (a: Row) => async () => {
    const draft = drafts.find((d) => d.apartment_id === a.id && String(d.end_date) > String(a.contract_end));
    if (draft) await supabase.from('contracts').update({ status: 'נחתם' }).eq('id', draft.id);
    snooze(`a${a.id}:${a.contract_end}`, '9999-12-31'); // the old end date; a new end date reminds again when due
    onDone();
  };
  const contracts = ending.filter((a) => visible(`a${a.id}:${a.contract_end}`)), due = tasks.filter((t) => visible(`t${t.id}`));
  const ins = policies.filter((p) => visible(`i${p.id}`));
  return (
    <Card>
      <Group justify="space-between" mb="sm"><Title order={4}>בקרוב</Title><Anchor component={Link} href="/tasks/" size="sm">כל התזכורות</Anchor></Group>
      <Stack gap="xs">
        {contracts.map((a) => <Group key={`a${a.id}`} gap="xs" justify="space-between" wrap="nowrap"><Group gap="xs"><Badge color={String(a.contract_end) < today ? 'red' : 'orange'} variant="light">חוזה</Badge>
          <Text size="sm">{String(a.name)}: החוזה {String(a.contract_end) < today ? 'הסתיים' : 'מסתיים'} ב-{shortDate(a.contract_end)}</Text></Group>
          <ReminderMenu actions={[{ label: 'החוזה נחתם', run: signed(a) }, ...later(`a${a.id}:${a.contract_end}`)]} /></Group>)}
        {due.map((t) => <Group key={t.id} gap="xs" justify="space-between" wrap="nowrap"><Group gap="xs"><Badge color={String(t.due_date) < today ? 'red' : 'sea'} variant="light">{shortDate(t.due_date)}</Badge><Text size="sm">{String(t.title)}</Text></Group>
          <ReminderMenu actions={[{ label: 'בוצע', run: async () => { await supabase.from('tasks').update({ done: true }).eq('id', t.id); onDone(); } }, ...later(`t${t.id}`)]} /></Group>)}
        {ins.map((p) => <Group key={`i${p.id}`} gap="xs" justify="space-between" wrap="nowrap"><Group gap="xs"><Badge color={String(p.end_date) < today ? 'red' : 'orange'} variant="light">ביטוח</Badge>
          <Text size="sm">{String(apartments.find((a) => a.id === p.apartment_id)?.name ?? '')}: הביטוח {String(p.end_date) < today ? 'הסתיים' : 'מסתיים'} ב-{shortDate(p.end_date)}. <Anchor component={Link} href="/insurance/" size="sm">להעלאת פוליסה חדשה</Anchor></Text></Group>
          <ReminderMenu actions={[{ label: 'הביטוח חודש', run: () => { snooze(`i${p.id}`, '9999-12-31'); rerender((n) => n + 1); } }, ...later(`i${p.id}`)]} /></Group>)}
        {contracts.length + due.length + ins.length === 0 && <Text c="dimmed" size="sm">אין חוזים או תזכורות ב-60 הימים הקרובים.</Text>}
      </Stack>
    </Card>
  );
}
