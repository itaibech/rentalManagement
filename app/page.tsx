'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ActionIcon, Alert, Anchor, Badge, Box, Button, Card, FileButton, Group, Modal, MultiSelect, NumberInput, Select, SimpleGrid, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core';
import { shortDate, useLookups } from '@/components/EntityPage';
import { AttachmentsButton, PASTE_HINT, uploadFiles, usePasteFiles } from '@/components/Attachments';
import { recordMonth } from '@/components/MonthSummary';
import { balances, settle, transferDue, type Member, type Settlement } from '@/lib/balance';
import { heDate } from '@/lib/contracts';
import { ils, supabase, type Row } from '@/lib/supabase';

const day = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const addMonth = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7); };
const monthStart = () => new Date().toISOString().slice(0, 7) + '-01';

interface Data { bal: Map<number, number>; tasks: Row[]; rentThisMonth: number; openExpenses: number; due: string; done: Row[]; open: number; nextMonth: string }

function useDashboard(members: Row[]) {
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(async () => {
    const open = (t: string) => supabase.from(t).select('*').eq('settled', false);
    const [e, r, t, k, m] = await Promise.all([open('expenses'), open('rent_payments'), open('transfers'),
      supabase.from('tasks').select('*').eq('done', false).lte('due_date', day(60)).order('due_date'),
      supabase.from('rent_payments').select('amount').eq('month', monthStart())]);
    const last = await supabase.from('rent_payments').select('month').order('month', { ascending: false }).limit(1);
    setData({
      bal: balances(members as unknown as Member[], e.data ?? [], r.data ?? [], t.data ?? []),
      tasks: (k.data ?? []) as Row[],
      rentThisMonth: (m.data ?? []).reduce((s, x) => s + Number(x.amount), 0),
      openExpenses: (e.data ?? []).reduce((s, x) => s + Number(x.amount), 0),
      // Latest open rent month decides the deadline (November rent → 10 December).
      due: transferDue(String((r.data ?? []).map((x) => x.month).sort().pop() ?? monthStart()).slice(0, 7)),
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
      <Upcoming tasks={data.tasks} ending={ending} />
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

// Record one transfer: actual amount (partial allowed), date, method, note and receipt screenshots.
function TransferDialog({ s, name, onClose }: { s: Settlement; name: (id: number) => string; onClose: (saved: boolean) => void }) {
  const [f, setF] = useState({ amount: s.amount as number | '', date: day(0), method: 'העברה בנקאית', note: '' });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = useCallback((more: File[]) => setFiles((x) => [...x, ...more]), []);
  usePasteFiles(add);
  const amount = Number(f.amount) || 0, partial = amount > 0 && amount < s.amount;
  const save = async () => {
    if (amount <= 0) return setError('חסר למילוי: סכום');
    setBusy(true);
    const { data, error: e } = await supabase.from('transfers').insert({ from_member: s.from, to_member: s.to, amount, date: f.date, method: f.method,
      note: [partial && 'תשלום חלקי', f.note].filter(Boolean).join(' · ') || null }).select('id').single();
    const err = e?.message ?? (files.length && data ? await uploadFiles(files, { transfer_id: data.id }) : '');
    setBusy(false);
    if (err) return setError(e ? `השמירה נכשלה: ${err}` : `ההעברה נשמרה, אבל ${err}`);
    onClose(true);
  };
  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={600}>{name(s.from)} מעביר/ה ל{name(s.to)}</Text>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}><Stack>
        <NumberInput label="סכום שהועבר" description={`מתוך ${ils(s.amount)}. סכום נמוך יותר נשמר כתשלום חלקי`} required prefix="₪ " thousandSeparator decimalScale={2} min={0} max={s.amount} inputMode="decimal"
          value={f.amount} onChange={(v) => setF({ ...f, amount: v === '' ? '' : Number(v) })} />
        <TextInput type="date" label="תאריך ההעברה בפועל" value={f.date} onChange={(e) => setF({ ...f, date: e.currentTarget.value || day(0) })} />
        <Select label="אמצעי" data={['העברה בנקאית', 'ביט', 'פייבוקס', 'מזומן', 'קיזוז']} value={f.method} onChange={(v) => setF({ ...f, method: v ?? 'העברה בנקאית' })} allowDeselect={false} />
        <TextInput label="הערה" value={f.note} onChange={(e) => setF({ ...f, note: e.currentTarget.value })} />
        <Stack gap={4}>
          <Text size="sm" fw={500}>אסמכתא (צילום מסך או קובץ)</Text>
          {files.map((x, i) => <Group key={i} justify="space-between" wrap="nowrap"><Text size="sm" style={{ overflowWrap: 'anywhere' }}>{x.name}</Text>
            <ActionIcon variant="subtle" color="red" aria-label={`הסרת ${x.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>✕</ActionIcon></Group>)}
          <FileButton multiple onChange={add} accept="image/*,application/pdf">{(p) => <Button {...p} variant="light" size="xs" style={{ alignSelf: 'start' }}>בחירת קבצים</Button>}</FileButton>
          <Text size="xs" c="dimmed">{PASTE_HINT}</Text>
        </Stack>
        {error && <Alert color="red">{error}</Alert>}
        <Button type="submit" loading={busy}>{partial ? 'שמירת תשלום חלקי' : 'שמירת ההעברה'}</Button>
      </Stack></form>
    </Modal>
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
          <Text size="sm"><b>{name(Number(t.from_member))}</b> העביר/ה ל<b>{name(Number(t.to_member))}</b> <Text span fw={600} style={{ fontVariantNumeric: 'tabular-nums' }}>{ils(Number(t.amount))}</Text></Text>
          <Group gap="xs"><Text size="sm" c="dimmed">{t.note ? `${t.note} · ` : ''}הועבר ב-{heDate(String(t.date))}</Text>
            <AttachmentsButton link="transfer_id" id={t.id} label="אסמכתא" /></Group>
        </Group>
      ))}</Stack>
    </Card>
  );
}

// Special payment: someone paid for one or more partners (e.g. Itai paid for Lina). Saved as an expense "הוצאות נוספות".
function SpecialPayment({ members, onDone }: { members: Row[]; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<{ description: string; amount: number | ''; paid_by: string | null; for_members: string[]; date: string }>(
    { description: '', amount: '', paid_by: null, for_members: [], date: day(0) });
  const [error, setError] = useState('');
  const opts = members.map((m) => ({ value: String(m.id), label: String(m.name) }));
  const save = async () => {
    const missing = [!f.description && 'על מה התשלום', !f.amount && 'סכום', !f.paid_by && 'מי שילם'].filter(Boolean);
    if (missing.length) return setError(`חסר למילוי: ${missing.join(', ')}`);
    const { error: e } = await supabase.from('expenses').insert({ date: f.date, description: f.description, amount: f.amount, paid_by: Number(f.paid_by),
      category: 'הוצאות נוספות', for_members: f.for_members.length ? f.for_members.map(Number) : null });
    if (e) return setError(`השמירה נכשלה: ${e.message}`);
    setOpen(false); setError(''); setF({ description: '', amount: '', paid_by: null, for_members: [], date: day(0) }); onDone();
  };
  return <>
    <Button variant="light" onClick={() => setOpen(true)} style={{ alignSelf: 'start' }}>רישום תשלום מיוחד</Button>
    <Modal opened={open} onClose={() => setOpen(false)} title={<Text fw={600}>תשלום מיוחד</Text>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}><Stack>
        <TextInput label="על מה התשלום" required value={f.description} onChange={(e) => setF({ ...f, description: e.currentTarget.value })} />
        <NumberInput label="סכום" required prefix="₪ " thousandSeparator decimalScale={2} min={0} inputMode="decimal" value={f.amount} onChange={(v) => setF({ ...f, amount: v === '' ? '' : Number(v) })} />
        <Select label="מי שילם" required data={opts} value={f.paid_by} onChange={(v) => setF({ ...f, paid_by: v })} />
        <MultiSelect label="עבור מי" description="ריק = כל השותפים לפי החלק. אחרת רק מי שנבחר מחזיר בהתחשבנות הבאה" placeholder="כל השותפים" data={opts} value={f.for_members} onChange={(v) => setF({ ...f, for_members: v })} />
        <TextInput type="date" label="תאריך" value={f.date} onChange={(e) => setF({ ...f, date: e.currentTarget.value || day(0) })} />
        {error && <Alert color="red">{error}</Alert>}
        <Button type="submit">שמירה</Button>
      </Stack></form>
    </Modal>
  </>;
}

function Upcoming({ tasks, ending }: { tasks: Row[]; ending: Row[] }) {
  const today = day(0);
  return (
    <Card>
      <Group justify="space-between" mb="sm"><Title order={4}>בקרוב</Title><Anchor component={Link} href="/tasks/" size="sm">כל התזכורות</Anchor></Group>
      <Stack gap="xs">
        {ending.map((a) => <Group key={`a${a.id}`} gap="xs"><Badge color={String(a.contract_end) < today ? 'red' : 'orange'} variant="light">חוזה</Badge>
          <Text size="sm">{String(a.name)}: החוזה {String(a.contract_end) < today ? 'הסתיים' : 'מסתיים'} ב-{shortDate(a.contract_end)}</Text></Group>)}
        {tasks.map((t) => <Group key={t.id} gap="xs"><Badge color={String(t.due_date) < today ? 'red' : 'sea'} variant="light">{shortDate(t.due_date)}</Badge><Text size="sm">{String(t.title)}</Text></Group>)}
        {tasks.length + ending.length === 0 && <Text c="dimmed" size="sm">אין חוזים או תזכורות ב-60 הימים הקרובים.</Text>}
      </Stack>
    </Card>
  );
}
