'use client';
import { EntityPage } from '@/components/EntityPage';
import { AttachmentsButton } from '@/components/Attachments';

export default function Transfers() {
  return <EntityPage table="transfers" title="העברות" description="כסף שעבר בין השותפים (בנק, ביט, פייבוקס). העברה מקטינה את היתרה של המעביר ומגדילה של המקבל." addLabel="רישום העברה" order="date" fields={[
    { key: 'date', label: 'תאריך', type: 'date', required: true, default: new Date().toISOString().slice(0, 10) },
    { key: 'from_member', label: 'מעביר', type: 'member', required: true },
    { key: 'to_member', label: 'מקבל', type: 'member', required: true },
    { key: 'amount', label: 'סכום', type: 'money', required: true },
    { key: 'method', label: 'אמצעי', type: 'select', options: ['העברה בנקאית', 'ביט', 'פייבוקס', 'מזומן', 'קיזוז'], default: 'העברה בנקאית' },
    { key: 'note', label: 'הערה' },
    { key: 'caregiver', label: 'לקופת המטפלת', type: 'bool', default: false, hint: 'במקום ללינה: נחשב כתשלום ללינה, והכסף נשמר בקופה' },
    { key: 'held_by', label: 'הכסף בקופה אצל', type: 'member', hint: 'רק להעברה לקופה. ריק = איה', hideInTable: true },
    { key: 'settled', label: 'כבר התחשבנו על זה', type: 'bool', default: false, hideInTable: true },
  ]} rowActions={(r) => <AttachmentsButton link="transfer_id" id={r.id} label="אסמכתא" />} />;
}
