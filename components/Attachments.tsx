'use client';
import { useCallback, useEffect, useState } from 'react';
import { ActionIcon, Alert, Anchor, Button, FileButton, Group, Modal, Stack, Text } from '@mantine/core';
import { shortDate } from '@/components/EntityPage';
import { supabase, type Row } from '@/lib/supabase';

export type Link = 'contract_id' | 'rent_payment_id' | 'expense_id' | 'transfer_id' | 'insurance_id';

/** Ctrl/⌘+V anywhere on the page uploads pasted screenshots or copied files. Text pastes into inputs are left alone. */
export function usePasteFiles(upload: (files: File[]) => void) {
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
      upload(files.map((f, i) => (f.name === 'image.png' ? new File([f], `הדבקה-${stamp}${i ? `-${i + 1}` : ''}.png`, { type: f.type }) : f)));
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [upload]);
}

/** Storage keys must be ASCII; the real (often Hebrew) name is kept in attachments.name. */
export const storageKey = (file: File) => `${crypto.randomUUID()}.${(file.name.split('.').pop() ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin'}`;

/** Upload files one by one (keeps page order) and record them; returns an error message or ''. */
export async function uploadFiles(files: File[], links: Record<string, number | null>): Promise<string> {
  for (const file of files) {
    const path = storageKey(file);
    const up = await supabase.storage.from('rental').upload(path, file);
    const ins = up.error ? up : await supabase.from('attachments').insert({ name: file.name, path, ...links });
    if (ins.error) return `ההעלאה של ${file.name} נכשלה: ${ins.error.message}`;
  }
  return '';
}

export const PASTE_HINT = 'אפשר גם להדביק (Ctrl+V / ⌘+V) צילום מסך או קובץ שהועתק.';

/** Files chosen before the row exists; the caller uploads them after saving. */
export function PendingFiles({ files, setFiles }: { files: File[]; setFiles: (f: File[]) => void }) {
  const add = useCallback((more: File[]) => setFiles([...files, ...more]), [files, setFiles]);
  usePasteFiles(add);
  return (
    <Stack gap={4}>
      {files.map((x, i) => <Group key={i} justify="space-between" wrap="nowrap"><Text size="sm" style={{ overflowWrap: 'anywhere' }}>{x.name}</Text>
        <ActionIcon variant="subtle" color="red" aria-label={`הסרת ${x.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>✕</ActionIcon></Group>)}
      <FileButton multiple onChange={add} accept="image/*,application/pdf,.doc,.docx">{(p) => <Button {...p} variant="light" size="xs" style={{ alignSelf: 'start' }}>בחירת קבצים (אפשר כמה יחד)</Button>}</FileButton>
      <Text size="xs" c="dimmed">{PASTE_HINT}</Text>
    </Stack>
  );
}

/** Files attached to one row (signed contract, check photo, receipt). Private bucket, short-lived links. */
export function AttachmentsButton({ link, id, apartmentId, label = 'קבצים', onUploaded }: { link: Link; id: number; apartmentId?: number | null; label?: string; onUploaded?: () => void }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button size="compact-sm" variant="subtle" onClick={() => setOpen(true)}>{label}</Button>
    {open && <Modal opened onClose={() => setOpen(false)} title={label}><AttachmentList link={link} id={id} apartmentId={apartmentId} onUploaded={onUploaded} /></Modal>}
  </>;
}

export function AttachmentList({ link, id, apartmentId, onUploaded }: { link: Link; id: number; apartmentId?: number | null; onUploaded?: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    supabase.from('attachments').select('*').eq(link, id).order('created_at', { ascending: false }).then(({ data }) => setRows((data ?? []) as Row[]));
  }, [link, id]);
  useEffect(reload, [reload]);
  const upload = useCallback(async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    const err = await uploadFiles(files, { [link]: id, apartment_id: apartmentId ?? null });
    // A signed copy of a draft contract means it was signed: updates the apartment's rent and end date.
    if (!err && link === 'contract_id') await supabase.from('contracts').update({ status: 'נחתם' }).eq('id', id).eq('status', 'טיוטה');
    setError(err); setBusy(false); reload(); if (!err) onUploaded?.();
  }, [link, id, apartmentId, reload, onUploaded]);
  usePasteFiles(upload);
  const open = async (path: string) => {
    const { data } = await supabase.storage.from('rental').createSignedUrl(path, 60);
    if (data) window.open(data.signedUrl, '_blank', 'noopener');
  };
  const remove = async (r: Row) => {
    await supabase.storage.from('rental').remove([String(r.path)]);
    await supabase.from('attachments').delete().eq('id', r.id); reload();
  };
  return (
    <Stack>
      {rows.length === 0 && <Text c="dimmed" size="sm">אין קבצים עדיין. אפשר להעלות צילום או PDF.</Text>}
      <Text size="xs" c="dimmed">{PASTE_HINT}</Text>
      {rows.map((r) => (
        <Group key={r.id} justify="space-between" wrap="nowrap">
          <Anchor component="button" type="button" onClick={() => open(String(r.path))} style={{ overflowWrap: 'anywhere' }}>{String(r.name)}</Anchor>
          <Group gap="xs" wrap="nowrap"><Text size="xs" c="dimmed">{shortDate(r.created_at)}</Text>
            <ActionIcon color="red" variant="subtle" onClick={() => remove(r)} aria-label={`מחיקת ${r.name}`}>✕</ActionIcon></Group>
        </Group>
      ))}
      {error && <Alert color="red">{error}</Alert>}
      <FileButton multiple onChange={upload} accept="image/*,application/pdf,.doc,.docx">
        {(props) => <Button {...props} loading={busy} variant="light">העלאת קבצים (אפשר כמה יחד)</Button>}
      </FileButton>
    </Stack>
  );
}
