import { ImageIcon } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';

export const imageSchema = z.url({
  protocol: /^https$/,
  hostname: z.regexes.domain,
});

export function ProductPhoto({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border bg-muted text-muted-foreground">
      {url && !failed && imageSchema.safeParse(url).success ? (
        <img
          alt=""
          src={url}
          width={56}
          height={56}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      ) : (
        <ImageIcon aria-hidden className="size-5" />
      )}
    </div>
  );
}
