'use client';
import { useCallback, useEffect, useState } from 'react';
import { ActionIcon, Alert, Button, Card, CopyButton, FileButton, Group, Modal, NumberInput, SegmentedControl, Select, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { PASTE_HINT, uploadFiles, usePasteFiles } from '@/components/Attachments';
import { useMediaQuery } from '@mantine/hooks';
import { balances, settle, type Expense, type Member, type Rent, type Settlement, type Transfer } from '@/lib/balance';
import { ils, supabase, type Row } from '@/lib/supabase';

interface MonthData { rents: (Rent & Row)[]; expenses: (Expense & Row)[]; transfers: (Transfer & Row)[] }

// The month's rent + every open expense + open transfers, split by share.
function useMonth(month: string, version: number) {
  const [data, setData] = useState<MonthData | null>(null);
  const load = useCallback(async () => {
    const [r, e, t] = await Promise.all([
      supabase.from('rent_payments').select('*').eq('month', `${month}-01`).eq('settled', false),
      supabase.from('expenses').select('*').eq('settled', false),
      supabase.from('transfers').select('*').eq('settled', false)]);
    setData({ rents: (r.data ?? []) as MonthData['rents'], expenses: (e.data ?? []) as MonthData['expenses'], transfers: (t.data ?? []) as MonthData['transfers'] });
  }, [month]);
  useEffect(() => { load(); }, [load, version]);
  return { data, load };
}

/** Record month (YYYY-MM) rent for every apartment at its current rent and depositor. Existing rows are left alone. */
export async function recordMonth(month: string): Promise<string> {
  const { data } = await supabase.from('apartments').select('id, rent, deposit_member_id').gt('rent', 0).not('deposit_member_id', 'is', null);
  const rows = (data ?? []).map((a) => ({ month: `${month}-01`, apartment_id: a.id, amount: a.rent, deposited_to: a.deposit_member_id }));
  const { error } = await supabase.from('rent_payments').upsert(rows, { onConflict: 'month,apartment_id', ignoreDuplicates: true });
  return error?.message ?? '';
}

const today = () => new Date().toISOString().slice(0, 10);

// Record one transfer: actual amount (partial allowed), date, method, note and receipt screenshots.
/** Where to send the money: the recipient's bank details (from שותפים), with copy buttons. */
export function BankDetails({ id, name }: { id?: number; name?: string }) {
  const [m, setM] = useState<{ name: string; bank?: Row } | null>(null);
  useEffect(() => {
    const q = supabase.from('members').select('id, name');
    (id ? q.eq('id', id) : q.eq('name', name ?? '')).maybeSingle().then(async ({ data }) => {
      if (!data) return setM(null);
      const { data: bank } = await supabase.from('bank_accounts').select('*').eq('member_id', data.id).maybeSingle();
      setM({ name: String(data.name), bank: (bank ?? undefined) as Row | undefined });
    });
  }, [id, name]);
  if (!m) return null;
  if (!m.bank) return <Text size="xs" c="dimmed">אין פרטי חשבון ל{m.name}. אפשר להוסיף בעמוד ״חשבונות בנק״.</Text>;
  const b = m.bank, rows: [string, unknown][] = [['שם', b.holder || m.name], ['בנק', b.bank], ['סניף', b.branch], ['חשבון', b.account]];
  return (
    <Card withBorder p="sm" bg="var(--mantine-color-default-hover)">
      <Text size="sm" fw={600} mb={4}>להעברה לחשבון של {m.name}</Text>
      {rows.filter(([, v]) => v).map(([label, v]) => (
        <Group key={label} justify="space-between" gap="xs" wrap="nowrap">
          <Text size="sm"><Text span c="dimmed" size="sm">{label}: </Text>{String(v)}</Text>
          <CopyButton value={String(v)}>{({ copied, copy }) => <Button size="compact-xs" variant="subtle" onClick={copy}>{copied ? 'הועתק' : 'העתקה'}</Button>}</CopyButton>
        </Group>))}
    </Card>
  );
}

/** Money owed to לינה can go to her directly or into the מטפלת fund (still counts as paid to her). */
export const CAREGIVER_FOR = 'לינה';
/** Who keeps the מטפלת fund. */
export const FUND_HOLDER = 'איה';

export function TransferDialog({ s, name, onClose }: { s: Settlement; name: (id: number) => string; onClose: (saved: boolean) => void }) {
  const [f, setF] = useState({ amount: s.amount as number | '', date: today(), method: 'העברה בנקאית', note: '', fund: false });
  const forLina = name(s.to) === CAREGIVER_FOR;
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = useCallback((more: File[]) => setFiles((x) => [...x, ...more]), []);
  usePasteFiles(add);
  const amount = Number(f.amount) || 0, partial = amount > 0 && amount < s.amount;
  const save = async () => {
    if (amount <= 0) return setError('חסר למילוי: סכום');
    setBusy(true);
    const { data, error: e } = await supabase.from('transfers').insert({ from_member: s.from, to_member: s.to, amount, date: f.date, method: f.method, caregiver: forLina && f.fund,
      note: [partial && 'תשלום חלקי', f.note].filter(Boolean).join(' · ') || null }).select('id').single();
    const err = e?.message ?? (files.length && data ? await uploadFiles(files, { transfer_id: data.id }) : '');
    setBusy(false);
    if (err) return setError(e ? `השמירה נכשלה: ${err}` : `ההעברה נשמרה, אבל ${err}`);
    onClose(true);
  };
  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={600}>{name(s.from)} מעביר/ה {f.fund ? 'לקופת המטפלת' : `ל${name(s.to)}`}</Text>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}><Stack>
        {forLina && <Stack gap={4}><Text size="sm" fw={500}>לאן הכסף הולך</Text>
          <SegmentedControl fullWidth value={f.fund ? 'fund' : 'direct'} onChange={(v) => setF({ ...f, fund: v === 'fund' })}
            data={[{ value: 'direct', label: `ל${name(s.to)}` }, { value: 'fund', label: 'לקופת המטפלת' }]} />
          {f.fund && <Text size="xs" c="dimmed">נחשב כתשלום ל{name(s.to)}. הכסף נשמר בקופת המטפלת (אצל איה).</Text>}</Stack>}
        {f.fund ? <BankDetails name={FUND_HOLDER} /> : <BankDetails id={s.to} />}
        <NumberInput label="סכום שהועבר" description={`מתוך ${ils(s.amount)}. סכום נמוך יותר נשמר כתשלום חלקי`} required prefix="₪ " thousandSeparator decimalScale={2} min={0} max={s.amount} inputMode="decimal"
          value={f.amount} onChange={(v) => setF({ ...f, amount: v === '' ? '' : Number(v) })} />
        <TextInput type="date" label="תאריך ההעברה בפועל" value={f.date} onChange={(e) => setF({ ...f, date: e.currentTarget.value || today() })} />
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

const sum = (rows: { amount: number }[]) => rows.reduce((s, x) => s + Number(x.amount), 0);
const num = { style: { fontVariantNumeric: 'tabular-nums' as const }, ta: 'end' as const };

export function MonthSummary({ month, members, version }: { month: string; members: Row[]; version: number }) {
  const { data, load } = useMonth(month, version);
  if (!data || !members.length) return null;
  if (!data.rents.length && !data.expenses.length) return (
    <Alert color="sea" variant="light">לא נרשם עדיין שכר דירה ל-{month}. לחצו על &quot;רישום החודש לכל הדירות&quot; כדי לחשב מי מעביר למי.</Alert>
  );
  const ms = members as unknown as Member[];
  const bal = balances(ms, data.expenses, data.rents, data.transfers);
  const rent = sum(data.rents), exp = sum(data.expenses);
  return (
    <Card>
      <Stack gap="sm">
        <Group justify="space-between" align="baseline">
          <Title order={4}>חלוקת {month}</Title>
          <Text size="sm" c="dimmed">שכר דירה {ils(rent)}{exp > 0 && ` · פחות הוצאות פתוחות ${ils(exp)}`} = לחלוקה {ils(rent - exp)}</Text>
        </Group>
        <SplitTable members={ms} data={data} bal={bal} net={rent - exp} />
        <Transfers list={settle(bal)} members={ms} data={data} onDone={load} />
      </Stack>
    </Card>
  );
}

function SplitTable({ members, data, bal, net }: { members: Member[]; data: MonthData; bal: Map<number, number>; net: number }) {
  const mobile = useMediaQuery('(max-width: 48em)');
  const of = (rows: { amount: number }[], key: 'deposited_to' | 'paid_by', id: number) =>
    sum(rows.filter((r) => (r as unknown as Record<string, number>)[key] === id));
  const label = (v: number) => (Math.abs(v) < 1 ? 'מאוזן' : `${v > 0 ? 'מקבל/ת' : 'מעביר/ה'} ${ils(Math.abs(v))}`);
  const color = (v: number) => (Math.abs(v) < 1 ? 'dimmed' : v > 0 ? 'green.7' : 'red.7');
  if (mobile) return (
    <Stack gap="xs">{members.map((m) => {
      const v = bal.get(m.id) ?? 0;
      return (
        <div key={m.id}>
          <Group justify="space-between"><Text fw={600}>{m.name} <Text span size="xs" c="dimmed">{Math.round(Number(m.share) * 1000) / 10}%</Text></Text>
            <Text fw={600} c={color(v)}>{label(v)}</Text></Group>
          <Text size="xs" c="dimmed">מגיע {ils(Number(m.share) * net)} · צ׳קים {ils(of(data.rents, 'deposited_to', m.id))} · הוצאות {ils(of(data.expenses, 'paid_by', m.id))}</Text>
        </div>
      );
    })}</Stack>
  );
  return (
    <Table miw={560}>
      <Table.Thead><Table.Tr>
        <Table.Th>שותף</Table.Th><Table.Th {...num}>חלק</Table.Th><Table.Th {...num}>מגיע לו/ה</Table.Th>
        <Table.Th {...num}>צ׳קים שהופקדו אצלו/ה</Table.Th><Table.Th {...num}>הוצאות ששילם/ה</Table.Th><Table.Th {...num}>יתרה</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{members.map((m) => {
        const v = bal.get(m.id) ?? 0;
        return (
          <Table.Tr key={m.id}>
            <Table.Td fw={600}>{m.name}</Table.Td>
            <Table.Td {...num}>{Math.round(Number(m.share) * 1000) / 10}%</Table.Td>
            <Table.Td {...num}>{ils(Number(m.share) * net)}</Table.Td>
            <Table.Td {...num}>{ils(of(data.rents, 'deposited_to', m.id))}</Table.Td>
            <Table.Td {...num}>{ils(of(data.expenses, 'paid_by', m.id))}</Table.Td>
            <Table.Td {...num} c={color(v)} fw={600}>{label(v)}</Table.Td>
          </Table.Tr>
        );
      })}</Table.Tbody>
    </Table>
  );
}

function Transfers({ list, members, data, onDone }: { list: Settlement[]; members: Member[]; data: MonthData; onDone: () => void }) {
  const [busy, setBusy] = useState('');
  const name = (id: number) => members.find((m) => m.id === id)?.name ?? '';
  const [open, setOpen] = useState<Settlement | null>(null);
  // Balanced: close the month so next month starts from zero.
  const close = async () => {
    setBusy('close');
    const ids = (rows: Row[]) => rows.map((r) => r.id);
    await Promise.all([
      supabase.from('rent_payments').update({ settled: true }).in('id', ids(data.rents)),
      supabase.from('expenses').update({ settled: true }).in('id', ids(data.expenses)),
      supabase.from('transfers').update({ settled: true }).in('id', ids(data.transfers))]);
    setBusy(''); onDone();
  };
  if (!list.length) return (
    <Group justify="space-between"><Text c="green.7" fw={600}>כל ההעברות של החודש בוצעו.</Text>
      <Button size="xs" color="green" loading={busy === 'close'} onClick={close}>סגירת החודש</Button></Group>
  );
  return (
    <Stack gap={6}>
      <Text fw={600}>מי מעביר למי</Text>
      {list.map((s) => (
        <Group key={`${s.from}-${s.to}`} justify="space-between" gap="xs">
          <Text><b>{name(s.from)}</b> מעביר/ה ל<b>{name(s.to)}</b> <Text span fw={600} {...num}>{ils(s.amount)}</Text></Text>
          <Button size="xs" variant="light" onClick={() => setOpen(s)}>סימון כהועבר</Button>
        </Group>
      ))}
      {open && <TransferDialog s={open} name={name} onClose={(saved) => { setOpen(null); if (saved) onDone(); }} />}
    </Stack>
  );
}
