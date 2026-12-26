'use client';
import { Group, Text } from '@mantine/core';
import { EntityPage, nameOf, useLookups } from '@/components/EntityPage';
import { ExpenseActions, SharesCell, useSharePayments } from '@/components/ExpenseShares';
import { ils } from '@/lib/supabase';
import { AttachmentsButton } from '@/components/Attachments';

export default function Expenses() {
  const { members } = useLookups();
  const { payments, load } = useSharePayments();
  return <EntityPage table="expenses" title="הוצאות" description="כל תשלום על הדירות. מי ששילם מקבל בחזרה מכל שותף את החלק שלו." addLabel="רישום הוצאה" order="date" fields={[
    { key: 'date', label: 'תאריך', type: 'date', required: true, default: new Date().toISOString().slice(0, 10) },
    { key: 'description', label: 'תיאור', required: true },
    { key: 'category', label: 'סוג', type: 'select', options: ['שוטף', 'ביטוח', 'שיפוץ', 'מיסים', 'אחר', 'הוצאות נוספות'], default: 'שוטף' },
    { key: 'apartment_id', label: 'דירה', type: 'apartment' },
    { key: 'amount', label: 'סכום', type: 'money', required: true },
    { key: 'paid_by', label: 'שולם ע״י', type: 'member', required: true },
    { key: 'for_members', label: 'עבור', type: 'members', hint: 'ריק = כל השותפים לפי החלק. אחרת רק מי שנבחר מחזיר' },
    { key: 'settled', label: 'כבר התחשבנו על זה', type: 'bool', default: false, hint: 'הוצאה מסומנת לא נספרת ביתרות', hideInTable: true },
  ]} columns={[{ label: 'חלוקה ותשלומים', render: (r) => <SharesCell row={r} members={members} payments={payments} /> }]}
  onChange={load}
  rowActions={(r, reload) => <Group gap={4} wrap="nowrap"><AttachmentsButton link="expense_id" id={r.id} apartmentId={r.apartment_id ? Number(r.apartment_id) : null} label="קבלה" />
    <ExpenseActions row={r} members={members} payments={payments} onDone={() => { reload(); load(); }} /></Group>}
  preview={(v, l) => {
    const amount = Number(v.amount ?? 0);
    if (!amount || !v.paid_by) return null;
    const group = Array.isArray(v.for_members) && v.for_members.length ? l.members.filter((m) => (v.for_members as number[]).includes(m.id)) : l.members;
    const total = group.reduce((s, m) => s + Number(m.share), 0);
    const others = group.filter((m) => m.id !== v.paid_by).map((m) => `${m.name} ${ils(amount * Number(m.share) / total)}`);
    return <Text size="sm" c="dimmed">{nameOf(l.members, v.paid_by)} יקבל/תקבל בחזרה: {others.join(', ')}</Text>;
  }} />;
}
