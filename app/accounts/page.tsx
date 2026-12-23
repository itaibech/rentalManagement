'use client';
import { EntityPage } from '@/components/EntityPage';

// Each partner's bank account, shown to whoever transfers money to them.
export default function Accounts() {
  return <EntityPage table="bank_accounts" title="חשבונות בנק" description="לאן להעביר כסף לכל שותף. הפרטים מוצגים בחלון ההעברה, וכל שותף יכול לעדכן אותם."
    addLabel="הוספת חשבון" order="member_id" ascending fields={[
    { key: 'member_id', label: 'שותף', type: 'member', required: true },
    { key: 'holder', label: 'שם בעל החשבון' },
    { key: 'bank', label: 'בנק', hint: 'למשל: 12 פועלים' },
    { key: 'branch', label: 'סניף' },
    { key: 'account', label: 'מספר חשבון', required: true },
  ]} />;
}
