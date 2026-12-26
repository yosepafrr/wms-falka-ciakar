import { useEffect, useEffectEvent } from 'react';

/** Alat scan mengetik jauh lebih cepat daripada jari. */
const maxKeyGap = 100;
const minLength = 4;

function isTextField(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.matches('input, textarea, select, [role="combobox"]'))
  );
}

/**
 * Menangkap alat scan yang bekerja seperti keyboard dan diakhiri Enter, tanpa
 * perlu menyentuh kolom isian lebih dulu.
 */
export function useScanner(onScan: (code: string) => void) {
  const handleScan = useEffectEvent(onScan);

  useEffect(() => {
    let buffer = '';
    let lastKeyAt = 0;

    function readKey(event: KeyboardEvent) {
      if (
        event.isComposing ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        isTextField(event.target)
      ) {
        buffer = '';
        return;
      }
      if (event.timeStamp - lastKeyAt > maxKeyGap) buffer = '';
      if (event.key === 'Enter') {
        if (buffer.length < minLength) return;
        // Enter dari alat scan tidak boleh menekan tombol yang sedang fokus.
        event.preventDefault();
        event.stopPropagation();
        const code = buffer;
        buffer = '';
        handleScan(code);
        return;
      }
      if (event.key.length !== 1) return;
      buffer += event.key;
      lastKeyAt = event.timeStamp;
    }

    window.addEventListener('keydown', readKey, true);
    return () => window.removeEventListener('keydown', readKey, true);
  }, []);
}
