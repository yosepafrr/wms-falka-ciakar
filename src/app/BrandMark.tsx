/** Logo Satu atap: platform dan seller bertemu di satu gudang (ADR-022). */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 96 96" className={className}>
      <g fill="none" strokeWidth="13">
        <path className="stroke-logo-wall" d="M18.5 86V42.5L54 14" />
        <path className="stroke-logo-roof" d="M77.5 86V42.5L59.5 28" />
      </g>
      <rect className="fill-logo-parcel" x="33" y="56" width="30" height="30" />
    </svg>
  );
}
