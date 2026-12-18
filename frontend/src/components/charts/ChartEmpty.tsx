/** Quiet placeholder for a chart whose series is empty. */
export function ChartEmpty({ height = 200, children }: { height?: number; children: React.ReactNode }) {
  return (
    <div
      className="grid place-items-center rounded-control border border-dashed border-line px-6 text-center text-sm text-ink-3"
      style={{ height }}
    >
      <p className="max-w-[28rem] leading-6">{children}</p>
    </div>
  );
}
