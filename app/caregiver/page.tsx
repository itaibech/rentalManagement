'use client';
import { useCallback, useEffect, useState } from 'react';
import { ActionIcon, Alert, Badge, Button, Card, Group, Modal, NumberInput, Select, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { AttachmentsButton, deleteRow, PendingFiles, uploadFiles } from '@/components/Attachments';
import { ConfirmDelete, shortDate } from '@/components/EntityPage';
import { BankDetails, CAREGIVER_FOR, FUND_HOLDER } from '@/components/MonthSummary';
import { ils, supabase, type Row } from '@/lib/supabase';

// The מטפלת fund: deposits are transfers marked caregiver (they count as paid to לינה),
// payments to the caregiver come out of it. Every action stays in the log with its proof.
interface Entry { kind: 'in' | 'out'; id: number; date: string; amount: number; member: number; holder: number; note: string; created: string; balance: number }
const HOLDER = FUND_HOLDER;
const METHODS = ['העברה בנקאית', 'ביט', 'פייבוקס', 'מזומן'];
const today = () => new Date().toISOString().slice(0, 10);

function useFund() {
  const [members, setMembers] = useState<Row[]>([]);
  const [log, setLog] = useState<Entry[] | null>(null);
  const load = useCallback(async () => {
    const [m, t, p] = await Promise.all([supabase.from('members').select('*').order('id'),
      supabase.from('transfers').select('*').eq('caregiver', true), supabase.from('caregiver_payments').select('*')]);
    const ins = (t.data ?? []).map((r: Row): Omit<Entry, 'balance'> => ({ kind: 'in', id: Number(r.id), date: String(r.date), amount: Number(r.amount),
      member: Number(r.from_member), holder: Number(r.held_by), note: String(r.note ?? ''), created: String(r.created_at ?? '') }));
    const outs = (p.data ?? []).map((r: Row): Omit<Entry, 'balance'> => ({ kind: 'out', id: Number(r.id), date: String(r.date), amount: Number(r.amount),
      member: Number(r.paid_by), holder: Number(r.paid_by), note: String(r.note ?? ''), created: String(r.created_at ?? '') }));
    let run = 0;
    const sorted = [...ins, ...outs].sort((a, b) => a.date.localeCompare(b.date) || a.created.localeCompare(b.created))
      .map((e) => ({ ...e, balance: (run += e.kind === 'in' ? e.amount : -e.amount) }));
    setMembers((m.data ?? []) as Row[]);
    setLog(sorted.reverse());
  }, []);
  useEffect(() => { load(); }, [load]);
  return { members, log, load };
}

export default function Caregiver() {
  const { members, log, load } = useFund();
  const [dialog, setDialog] = useState<'in' | 'out' | null>(null);
  const name = (id: number) => String(members.find((m) => m.id === id)?.name ?? '');
  const held = new Map<number, number>();
  for (const e of log ?? []) held.set(e.holder, (held.get(e.holder) ?? 0) + (e.kind === 'in' ? e.amount : -e.amount));
  const total = [...held.values()].reduce((a, b) => a + b, 0);
  return (
    <Stack>
      <div><Title order={2}>מטפלת</Title><Text c="dimmed" size="sm">כסף שמגיע ל{CAREGIVER_FOR} ומועבר לקופת המטפלת במקום אליה. הקופה מוחזקת אצל {HOLDER}, וכל תשלום למטפלת יורד ממנה.</Text></div>
      <Card>
        <Text c="dimmed" size="sm">יתרה בקופה</Text>
        <Text size="xl" fw={700} c={total < 0 ? 'red' : undefined} style={{ fontVariantNumeric: 'tabular-nums' }}>{ils(total)}</Text>
        <Group gap="xs" mt={4}>{[...held].filter(([, v]) => Math.abs(v) >= 0.5).map(([id, v]) => <Badge key={id} variant="light" color="sand" radius="sm">אצל {name(id)}: {ils(v)}</Badge>)}</Group>
        <Group mt="md"><Button onClick={() => setDialog('out')}>תשלום למטפלת</Button><Button variant="light" onClick={() => setDialog('in')}>הפקדה לקופה</Button></Group>
      </Card>
      <FundLog log={log} name={name} onDeleted={load} />
      {dialog && <FundDialog mode={dialog} members={members} onClose={(saved) => { setDialog(null); if (saved) load(); }} />}
    </Stack>
  );
}

function FundLog({ log, name, onDeleted }: { log: Entry[] | null; name: (id: number) => string; onDeleted: () => void }) {
  const [removing, setRemoving] = useState<Entry | null>(null);
  if (!log) return <Text c="dimmed">טוען…</Text>;
  if (!log.length) return <Text c="dimmed" ta="center" py="xl">עדיין אין פעולות בקופה. הפקדה נרשמת כאן או ב״מי חייב למי״ בבחירת ״לקופת המטפלת״.</Text>;
  return (
    <Card><Title order={4} mb="sm">יומן פעולות</Title>
      <Table.ScrollContainer minWidth={560}><Table>
        <Table.Thead><Table.Tr><Table.Th>תאריך</Table.Th><Table.Th>פעולה</Table.Th><Table.Th>סכום</Table.Th><Table.Th>יתרה</Table.Th><Table.Th>הערה</Table.Th><Table.Th>אסמכתא</Table.Th><Table.Th w={40} /></Table.Tr></Table.Thead>
        <Table.Tbody>{log.map((e) => (
          <Table.Tr key={`${e.kind}${e.id}`}>
            <Table.Td>{shortDate(e.date)}</Table.Td>
            <Table.Td>{e.kind === 'in' ? `הפקדה מ${name(e.member)} (אצל ${name(e.holder)})` : `תשלום למטפלת ע״י ${name(e.member)}`}</Table.Td>
            <Table.Td c={e.kind === 'in' ? 'green' : 'red'} style={{ fontVariantNumeric: 'tabular-nums' }}>{e.kind === 'in' ? '+' : '−'}{ils(e.amount)}</Table.Td>
            <Table.Td style={{ fontVariantNumeric: 'tabular-nums' }}>{ils(e.balance)}</Table.Td>
            <Table.Td>{e.note}</Table.Td>
            <Table.Td><AttachmentsButton link={e.kind === 'in' ? 'transfer_id' : 'caregiver_payment_id'} id={e.id} label="אסמכתא" /></Table.Td>
            <Table.Td><ActionIcon color="red" variant="subtle" aria-label="מחיקה" title="מחיקה" onClick={() => setRemoving(e)}>✕</ActionIcon></Table.Td>
          </Table.Tr>))}
        </Table.Tbody></Table></Table.ScrollContainer>
      {removing && <ConfirmDelete what={removing.kind === 'in' ? 'ההפקדה' : 'התשלום למטפלת'}
        details={<Text size="sm">{shortDate(removing.date)} · {ils(removing.amount)} · {name(removing.member)}{removing.note && ` · ${removing.note}`}</Text>}
        note={removing.kind === 'in' ? `ההפקדה תימחק גם מההעברות, והחוב ל${CAREGIVER_FOR} יחזור ב״מי חייב למי״. האסמכתא תימחק.` : 'הסכום יחזור ליתרת הקופה. האסמכתא תימחק.'}
        onConfirm={() => deleteRow(removing.kind === 'in' ? 'transfers' : 'caregiver_payments', removing.id)}
        onClose={(done) => { setRemoving(null); if (done) onDeleted(); }} />}
    </Card>
  );
}

// 'out' = payment to the caregiver by the holder; 'in' = a partner pays what they owe לינה into the fund.
async function saveFund(mode: 'in' | 'out', f: { member: string; amount: number; date: string; method: string; note: string }, lina: number) {
  const base = { amount: f.amount, date: f.date, method: f.method, note: f.note || null };
  const q = mode === 'out'
    ? supabase.from('caregiver_payments').insert({ ...base, paid_by: Number(f.member) })
    : supabase.from('transfers').insert({ ...base, from_member: Number(f.member), to_member: lina, caregiver: true });
  const { data, error } = await q.select('id').single();
  return { id: data ? Number(data.id) : null, error: error?.message ?? '' };
}

function FundDialog({ mode, members, onClose }: { mode: 'in' | 'out'; members: Row[]; onClose: (saved: boolean) => void }) {
  const lina = Number(members.find((m) => m.name === CAREGIVER_FOR)?.id);
  const holder = String(members.find((m) => m.name === HOLDER)?.id ?? '');
  const [f, setF] = useState({ member: mode === 'out' ? holder : '', amount: '' as number | '', date: today(), method: METHODS[0], note: '' });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    const missing = [!f.member && (mode === 'out' ? 'מי שילם' : 'מי מפקיד'), !(Number(f.amount) > 0) && 'סכום'].filter(Boolean);
    if (missing.length) return setError(`חסר למילוי: ${missing.join(', ')}`);
    setBusy(true);
    const r = await saveFund(mode, { ...f, amount: Number(f.amount) }, lina);
    const err = r.error || (files.length && r.id ? await uploadFiles(files, { [mode === 'out' ? 'caregiver_payment_id' : 'transfer_id']: r.id }) : '');
    setBusy(false);
    if (err) return setError(r.error ? `השמירה נכשלה: ${err}` : `נשמר, אבל ${err}`);
    onClose(true);
  };
  const options = members.filter((m) => mode === 'out' || m.id !== lina).map((m) => ({ value: String(m.id), label: String(m.name) }));
  return (
    <Modal opened onClose={() => onClose(false)} title={<Text fw={600}>{mode === 'out' ? 'תשלום למטפלת' : 'הפקדה לקופת המטפלת'}</Text>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}><Stack>
        {mode === 'in' && <Text size="sm" c="dimmed">נחשב כתשלום ל{CAREGIVER_FOR} ב״מי חייב למי״.</Text>}
        {mode === 'in' && <BankDetails name={HOLDER} />}
        <Select label={mode === 'out' ? 'שולם ע״י' : 'מפקיד/ה'} data={options} value={f.member || null} onChange={(v) => setF({ ...f, member: v ?? '' })} required />
        <NumberInput label="סכום" required prefix="₪ " thousandSeparator decimalScale={2} min={0} inputMode="decimal" value={f.amount} onChange={(v) => setF({ ...f, amount: v === '' ? '' : Number(v) })} />
        <TextInput type="date" label="תאריך" value={f.date} onChange={(e) => setF({ ...f, date: e.currentTarget.value || today() })} />
        <Select label="אמצעי" data={METHODS} value={f.method} onChange={(v) => setF({ ...f, method: v ?? METHODS[0] })} allowDeselect={false} />
        <TextInput label="הערה" placeholder={mode === 'out' ? 'למשל: שכר דצמבר' : ''} value={f.note} onChange={(e) => setF({ ...f, note: e.currentTarget.value })} />
        <Stack gap={4}><Text size="sm" fw={500}>אסמכתא (צילום מסך או קובץ)</Text><PendingFiles files={files} setFiles={setFiles} /></Stack>
        {error && <Alert color="red">{error}</Alert>}
        <Button type="submit" loading={busy}>{mode === 'out' ? 'שמירת התשלום' : 'שמירת ההפקדה'}</Button>
      </Stack></form>
    </Modal>
  );
}
