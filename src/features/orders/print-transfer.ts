import { useState } from 'react';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/lib/supabase/client';
import { documentUrl } from './labels';

const projects = new Set(['qsqkvysqvpkubvhvifcu', 'ngbkgotiwvhalbstvarc']);
const value = import.meta.env.VITE_SUPABASE_URL?.trim();
const project = value && URL.canParse(value) ? new URL(value) : null;
const browser = navigator as Navigator & {
  userAgentData?: { platform: string };
};
// Chrome pada tablet bisa melaporkan Linux saat memakai situs desktop.
const desktopTablet =
  /Linux/i.test(browser.userAgent) &&
  /Chrome/i.test(browser.userAgent) &&
  !/CrOS/i.test(browser.userAgent) &&
  browser.maxTouchPoints > 1;
const isAndroid =
  browser.userAgentData?.platform === 'Android' ||
  /Android/i.test(browser.userAgent) ||
  desktopTablet;

export const useAndroidPrint =
  isAndroid &&
  project?.protocol === 'https:' &&
  projects.has(project.hostname.split('.')[0]) &&
  project.hostname === project.hostname.split('.')[0] + '.supabase.co';

function startPrint() {
  if (!project || !useAndroidPrint) return null;
  const id = crypto.randomUUID();
  const key = crypto.getRandomValues(new Uint8Array(32));
  const encoded = Array.from(key, (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const theme =
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const intent = `intent://label/${project.hostname.split('.')[0]}/${id}#Intent;scheme=falkaprint;package=id.falka.print;S.key=${encoded};S.theme=${theme};end`;
  return { id, key, intent };
}

function launch(intent: string) {
  const link = document.createElement('a');
  link.href = intent;
  link.rel = 'noreferrer';
  link.click();
}

export function usePrintTransfer() {
  const [ready, setReady] = useState<{ intent: string; expires: number }>();
  function reset() {
    setReady(undefined);
  }

  async function transfer(pdf: Blob) {
    const job = startPrint();
    if (!job) return;
    await sendPrint(job, pdf);
    setReady({ intent: job.intent, expires: Date.now() + 110_000 });
    if (navigator.userActivation?.isActive) launch(job.intent);
  }

  function openApp() {
    if (!ready) return;
    if (Date.now() >= ready.expires) {
      reset();
      return;
    }
    launch(ready.intent);
  }

  return { transfer, openApp, reset, ready: Boolean(ready) };
}

async function sendPrint(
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
  if (error) {
    const status =
      error instanceof FunctionsHttpError ? error.context.status : null;
    throw new Error(
      `Label gagal dikirim ke Cetak Falka${status ? ` (HTTP ${status})` : ''}. Buka PDF untuk mencetak.`,
    );
  }
}

export function openPdf(pdf: Blob, tab: Window | null) {
  const url = documentUrl(pdf);
  if (tab && !tab.closed) {
    tab.location.href = url;
    return undefined;
  }
  return url;
}
