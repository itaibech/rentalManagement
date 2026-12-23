'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActionIcon, Alert, Anchor, Button, FileButton, Group, Modal, Stack, Text } from '@mantine/core';
import { ConfirmDelete, shortDate } from '@/components/EntityPage';
import { supabase, type Row } from '@/lib/supabase';

export type Link = 'contract_id' | 'rent_payment_id' | 'expense_id' | 'transfer_id' | 'insurance_id' | 'caregiver_payment_id';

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

const LINKS: Record<string, Link> = { contracts: 'contract_id', rent_payments: 'rent_payment_id', expenses: 'expense_id',
  transfers: 'transfer_id', insurance: 'insurance_id', caregiver_payments: 'caregiver_payment_id' };

/** Delete a row and its attached files (storage too, not just the links). Returns an error message or ''. */
export async function deleteRow(table: string, id: number): Promise<string> {
  const link = LINKS[table];
  const files = link ? (await supabase.from('attachments').select('path').eq(link, id)).data ?? [] : [];
  const { error } = await supabase.from(table).delete().eq('id', id);
  if (error) return error.message;
  if (files.length) await supabase.storage.from('rental').remove(files.map((f) => String(f.path)));
  return '';
}

/** Delete one attachment: the stored file and its record. */
export async function deleteFile(r: Row): Promise<string> {
  const { error } = await supabase.from('attachments').delete().eq('id', r.id);
  if (!error) await supabase.storage.from('rental').remove([String(r.path)]);
  return error?.message ?? '';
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
const kind = (name: string) => (/\.(png|jpe?g|gif|webp|heic|bmp)$/i.test(name) ? 'image' : /\.pdf$/i.test(name) ? 'pdf' : 'other');

/** Popup that shows images and PDFs in place; arrows move between the row's files (e.g. one photo per signed page). */
// Every page as a canvas, stacked in a scrollable column. pdf.js is loaded only when a PDF is opened.
function PdfPages({ url }: { url: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let dead = false;
    el.replaceChildren();
    (async () => {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
      const doc = await pdfjs.getDocument({ url }).promise;
      for (let n = 1; n <= doc.numPages && !dead; n++) {
        const page = await doc.getPage(n);
        const scale = (el.clientWidth / page.getViewport({ scale: 1 }).width) * Math.min(window.devicePixelRatio, 2);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        Object.assign(canvas, { width: viewport.width, height: viewport.height });
        Object.assign(canvas.style, { width: '100%', display: 'block', marginBottom: '8px', boxShadow: '0 0 0 1px #ddd' });
        el.append(canvas);
        await page.render({ canvas, viewport }).promise;
      }
    })().catch(() => setError(true));
    return () => { dead = true; };
  }, [url]);
  if (error) return <Text c="red">לא הצלחנו להציג את ה-PDF. אפשר לפתוח אותו בקישור למטה.</Text>;
  return <div ref={box} style={{ maxHeight: '75vh', overflowY: 'auto', touchAction: 'pan-y pinch-zoom' }} />;
}

export function FileViewer({ files, start = 0, onClose }: { files: Row[]; start?: number; onClose: () => void }) {
  const [i, setI] = useState(start);
  const [url, setUrl] = useState('');
  const f = files[i], name = String(f?.name ?? '');
  const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  useEffect(() => {
    setUrl('');
    if (f) supabase.storage.from('rental').createSignedUrl(String(f.path), 600).then(({ data }) => setUrl(data?.signedUrl ?? ''));
  }, [f]);
  return (
    <Modal opened onClose={onClose} size="xl" fullScreen={typeof window !== 'undefined' && window.innerWidth < 768}
      title={<Text fw={600} style={{ overflowWrap: 'anywhere' }}>{name}{files.length > 1 && ` (${i + 1}/${files.length})`}</Text>}>
      <Stack>
        {!url ? <Text c="dimmed">טוען…</Text>
          : kind(name) === 'image' ? <img src={url} alt={name} style={{ maxWidth: '100%', maxHeight: '75vh', objectFit: 'contain', margin: '0 auto', display: 'block' }} />
          // Phones/tablets can't scroll a PDF inside an iframe (iOS shows page 1 only), so draw the pages with pdf.js.
          : kind(name) === 'pdf' && touch ? <PdfPages url={url} />
          : kind(name) === 'pdf' ? <iframe src={url} title={name} style={{ width: '100%', height: '75vh', border: 0 }} />
          : <Text>אי אפשר להציג את סוג הקובץ הזה כאן. אפשר לפתוח או להוריד אותו בקישור למטה.</Text>}
        <Group justify="space-between">
          <Anchor href={url || undefined} target="_blank" rel="noopener" size="sm">פתיחה בחלון חדש / הורדה</Anchor>
          {files.length > 1 && <Group gap="xs">
            <Button size="xs" variant="light" disabled={i === 0} onClick={() => setI(i - 1)}>הקודם</Button>
            <Button size="xs" variant="light" disabled={i === files.length - 1} onClick={() => setI(i + 1)}>הבא</Button></Group>}
        </Group>
      </Stack>
    </Modal>
  );
}

export function AttachmentsButton({ link, id, apartmentId, label = 'קבצים', onUploaded }: { link: Link; id: number; apartmentId?: number | null; label?: string; onUploaded?: () => void }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(false);
  const [files, setFiles] = useState<Row[]>([]);
  const load = useCallback(() => {
    supabase.from('attachments').select('id, name, path').eq(link, id).order('created_at').then(({ data }) => setFiles((data ?? []) as Row[]));
  }, [link, id]);
  useEffect(load, [load]);
  return <>
    {files.length > 0 && <Button size="compact-sm" variant="subtle" onClick={() => setView(true)} aria-label={`צפייה ב${label}`}>צפייה{files.length > 1 ? ` (${files.length})` : ''}</Button>}
    <Button size="compact-sm" variant="subtle" onClick={() => setOpen(true)}>{label}</Button>
    {open && <Modal opened onClose={() => { setOpen(false); load(); }} title={label}><AttachmentList link={link} id={id} apartmentId={apartmentId} onUploaded={onUploaded} /></Modal>}
    {view && <FileViewer files={files} onClose={() => setView(false)} />}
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
  const [view, setView] = useState<number | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  return (
    <Stack>
      {rows.length === 0 && <Text c="dimmed" size="sm">אין קבצים עדיין. אפשר להעלות צילום או PDF.</Text>}
      <Text size="xs" c="dimmed">{PASTE_HINT}</Text>
      {rows.map((r) => (
        <Group key={r.id} justify="space-between" wrap="nowrap">
          <Anchor component="button" type="button" onClick={() => setView(rows.indexOf(r))} style={{ overflowWrap: 'anywhere' }}>{String(r.name)}</Anchor>
          <Group gap="xs" wrap="nowrap"><Text size="xs" c="dimmed">{shortDate(r.created_at)}</Text>
            <ActionIcon color="red" variant="subtle" onClick={() => setRemoving(r)} aria-label={`מחיקת ${r.name}`}>✕</ActionIcon></Group>
        </Group>
      ))}
      {error && <Alert color="red">{error}</Alert>}
      <FileButton multiple onChange={upload} accept="image/*,application/pdf,.doc,.docx">
        {(props) => <Button {...props} loading={busy} variant="light">העלאת קבצים (אפשר כמה יחד)</Button>}
      </FileButton>
      {view !== null && <FileViewer files={rows} start={view} onClose={() => setView(null)} />}
      {removing && <ConfirmDelete what={`הקובץ ${removing.name}`} onConfirm={() => deleteFile(removing)} onClose={(done) => { setRemoving(null); if (done) reload(); }} />}
    </Stack>
  );
}
