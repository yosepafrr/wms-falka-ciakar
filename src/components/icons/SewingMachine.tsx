import { createLucideIcon } from 'lucide-react';

/** Mesin jahit dengan gaya garis Lucide, yang belum menyediakan ikonnya. */
export const SewingMachine = createLucideIcon('sewing-machine', [
  ['rect', { x: '2', y: '18', width: '20', height: '3', rx: '1', key: 'base' }],
  [
    'path',
    {
      d: 'M19 18V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v3a1 1 0 0 0 1 1h9v7',
      key: 'body',
    },
  ],
  ['path', { d: 'M6 11v4', key: 'needle' }],
  ['path', { d: 'M4.5 15h3', key: 'foot' }],
  ['path', { d: 'M9 5V2.5', key: 'spool' }],
  ['path', { d: 'M7.5 2.5h3', key: 'spool-top' }],
  ['path', { d: 'M19 9h2.5', key: 'axle' }],
  ['path', { d: 'M21.5 7v4', key: 'wheel' }],
]);
