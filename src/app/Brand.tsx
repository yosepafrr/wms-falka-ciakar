import { BrandMark } from './BrandMark';

export function Brand() {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center">
        <BrandMark className="size-9" />
      </span>
      <span className="sidebar-label min-w-0 overflow-hidden text-base leading-tight font-semibold whitespace-nowrap">
        <span className="block">WMS </span>
        <span className="block">FALKA CIAKAR</span>
      </span>
    </div>
  );
}
