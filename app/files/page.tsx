'use client';
import { useCallback, useEffect, useState } from 'react';
import { deleteFile, FileViewer, PASTE_HINT, uploadFiles, usePasteFiles } from '@/components/Attachments';
import { ActionIcon, Alert, Anchor, Badge, Button, FileInput, Group, Select, Stack, Table, Text, Title } from '@mantine/core';
import { ConfirmDelete, shortDate, useLookups } from '@/components/EntityPage';
import { supabase, type Row } from '@/lib/supabase';

// Insurance policies, contracts, receipts. Private bucket "rental"; links are short-lived signed URLs.
export default function Files() {
  const { apartments } = useLookups();
  const [rows, setRows] = useState<Row[]>([]);
  const [apartment, setApartment] = useState<string | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    supabase.from('attachments').select('*').order('created_at', { ascending: false }).then(({ data }) => setRows((data ?? []) as Row[]));
  }, []);
  useEffect(reload, [reload]);

  const upload = useCallback(async (files: File[]) => {
    if (!files.length) return;
    setError(await uploadFiles(files, { apartment_id: apartment ? Number(apartment) : null })); reload();
  }, [apartment, reload]);
  usePasteFiles(upload);
  const [view, setView] = useState<number | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const aptName = (id: unknown) => String(apartments.find((a) => a.id === id)?.name ?? '');
  return (
    <Stack>
      <div><Title order={2}>מסמכים</Title><Text c="dimmed" size="sm">פוליסות ביטוח, חוזי שכירות וקבלות. הקבצים פרטיים ונגישים רק לשותפים.</Text></div>
      <Group align="end">
        <Select label="דירה" clearable data={apartments.map((a) => ({ value: String(a.id), label: String(a.name) }))} value={apartment} onChange={setApartment} />
        <FileInput multiple label="העלאת קבצים" placeholder="בחירת קובץ אחד או כמה" onChange={upload} value={[]} w={280} />
      </Group>
      <Text size="xs" c="dimmed">{PASTE_HINT}</Text>
      {error && <Alert color="red">{error}</Alert>}
      {rows.length === 0 && <Text c="dimmed" ta="center" py="xl">עדיין לא הועלו מסמכים. בחרו דירה (לא חובה) ואז קובץ.</Text>}
      <Table><Table.Tbody>{rows.map((r) => (
        <Table.Tr key={r.id}>
          <Table.Td><Anchor component="button" type="button" onClick={() => setView(rows.indexOf(r))}>{String(r.name)}</Anchor></Table.Td>
          <Table.Td>{r.apartment_id ? <Badge variant="light" color="sand" radius="sm">{aptName(r.apartment_id)}</Badge> : null}</Table.Td>
          <Table.Td>{shortDate(r.created_at)}</Table.Td>
          <Table.Td><Button size="compact-xs" variant="light" onClick={() => setView(rows.indexOf(r))}>צפייה</Button></Table.Td>
          <Table.Td><ActionIcon color="red" variant="subtle" onClick={() => setRemoving(r)} aria-label={`מחיקת ${r.name}`}>✕</ActionIcon></Table.Td>
        </Table.Tr>
      ))}</Table.Tbody></Table>
      {view !== null && <FileViewer files={rows} start={view} onClose={() => setView(null)} />}
      {removing && <ConfirmDelete what={`הקובץ ${removing.name}`} onConfirm={() => deleteFile(removing)} onClose={(done) => { setRemoving(null); if (done) reload(); }} />}
    </Stack>
  );
}
