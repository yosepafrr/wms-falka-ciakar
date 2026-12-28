import { getSupabaseClient } from '@/lib/supabase/client';
import { documentUrl } from './labels';

const projects = new Set(['qsqkvysqvpkubvhvifcu', 'ngbkgotiwvhalbstvarc']);
const value = import.meta.env.VITE_SUPABASE_URL?.trim();
const project = value && URL.canParse(value) ? new URL(value) : null;
export const useAndroidPrint =
  /Android/i.test(navigator.userAgent) &&
  project?.protocol === 'https:' &&
  projects.has(project.hostname.split('.')[0]) &&
  project.hostname === project.hostname.split('.')[0] + '.supabase.co';

export function startPrint() {
  if (!project || !useAndroidPrint) return null;
  const id = crypto.randomUUID();
  const key = crypto.getRandomValues(new Uint8Array(32));
  const encoded = Array.from(key, (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const theme =
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const intent = `intent://label/${project.hostname.split('.')[0]}/${id}#Intent;scheme=falkaprint;package=id.falka.print;S.key=${encoded};S.theme=${theme};end`;
  // Android memerlukan interaksi langsung. Aplikasi menunggu PDF yang sedang disiapkan.
  try {
    window.location.assign(intent);
  } catch {
    return null;
  }
  return { id, key };
}

export async function sendPrint(
  job: NonNullable<ReturnType<typeof startPrint>>,
  pdf: Blob,
) {
  if (pdf.size > 8 * 1024 * 1024)
    throw new Error(
      'Label terlalu besar. Buka PDF atau cetak dalam beberapa kelompok.',
    );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', job.key, 'AES-GCM', false, [
    'encrypt',
  ]);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    await pdf.arrayBuffer(),
  );
  const { error } = await getSupabaseClient().functions.invoke(
    'print-transfer',
    {
      headers: {
        'x-print-id': job.id,
        'Content-Type': 'application/octet-stream',
      },
      body: new Blob([iv, data], { type: 'application/octet-stream' }),
    },
  );
  if (error)
    throw new Error(
      'Label gagal dikirim ke Cetak Falka. Buka PDF untuk mencetak.',
    );
}

export function openPdf(pdf: Blob, tab: Window | null) {
  const url = documentUrl(pdf);
  if (tab && !tab.closed) {
    tab.location.href = url;
    return undefined;
  }
  return url;
}
