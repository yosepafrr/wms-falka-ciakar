import { useCallback, useEffect, useRef } from 'react';

const sounds = {
  shopee: '/sound/shopee_sound.mp3',
  tiktok: '/sound/tiktok_sound.mp3',
};

type Platform = keyof typeof sounds;

export function useNotificationSound() {
  const context = useRef<AudioContext | null>(null);
  const buffers = useRef(new Map<Platform, Promise<AudioBuffer>>());
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    if (!window.AudioContext) return;
    const cache = buffers.current;
    function unlock() {
      const audio = (context.current ??= new AudioContext());
      if (audio.state === 'suspended') void audio.resume().catch(() => {});
    }
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      void context.current?.close();
      queue.current = Promise.resolve();
      context.current = null;
      cache.clear();
    };
  }, []);

  return useCallback((platforms: string[]) => {
    const audio = context.current;
    if (!audio || audio.state !== 'running' || document.hidden) return;
    for (const platform of new Set(platforms)) {
      if (platform !== 'shopee' && platform !== 'tiktok') continue;
      queue.current = queue.current
        .then(async () => {
          let buffer = buffers.current.get(platform);
          if (!buffer) {
            buffer = fetch(sounds[platform])
              .then((response) => response.arrayBuffer())
              .then((bytes) => audio.decodeAudioData(bytes));
            buffers.current.set(platform, buffer);
          }
          const decoded = await buffer;
          if (audio.state !== 'running' || document.hidden) return;
          const source = audio.createBufferSource();
          source.buffer = decoded;
          source.connect(audio.destination);
          await new Promise<void>((resolve) => {
            source.onended = () => resolve();
            source.start();
          });
        })
        .catch(() => {
          // Notifikasi visual tetap berjalan jika peramban menolak suara.
          buffers.current.delete(platform);
        });
    }
  }, []);
}
