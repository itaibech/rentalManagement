'use client';
import { Badge } from '@mantine/core';
import { AttachmentsButton } from '@/components/Attachments';
import { EntityPage } from '@/components/EntityPage';

const soon = (end: unknown) => String(end) <= new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);

export default function Insurance() {
  return <EntityPage table="insurance" title="ביטוח" order="end_date" addLabel="פוליסה חדשה"
    description="פוליסת הביטוח של כל דירה. מעלים את הפוליסה העדכנית עם תאריכי התחלה וסיום, ו-60 יום לפני הסיום מופיעה תזכורת בדף הראשי."
    fields={[
      { key: 'apartment_id', label: 'דירה', type: 'apartment', required: true },
      { key: 'insurer', label: 'חברת ביטוח' },
      { key: 'policy_number', label: 'מספר פוליסה' },
      { key: 'start_date', label: 'תחילה', type: 'date', required: true },
      { key: 'end_date', label: 'סיום', type: 'date', required: true },
      { key: 'premium', label: 'פרמיה שנתית', type: 'money' },
      { key: 'notes', label: 'הערות', type: 'textarea', hideInTable: true },
    ]}
    attach={{ link: 'insurance_id', label: 'קבצי הפוליסה' }}
    rowActions={(r) => <>
      {soon(r.end_date) && <Badge color={String(r.end_date) < new Date().toISOString().slice(0, 10) ? 'red' : 'orange'} variant="light" mb={4}>לחדש</Badge>}
      <AttachmentsButton link="insurance_id" id={r.id} apartmentId={Number(r.apartment_id)} label="פוליסה" />
    </>}
    emptyText="עדיין אין פוליסות. הוסיפו את הפוליסה העדכנית של כל דירה ואז העלו את הקובץ בכפתור 'פוליסה'." />;
}
