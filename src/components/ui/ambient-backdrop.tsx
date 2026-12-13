export function AmbientBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="ambient-backdrop pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      <div className="ambient-grid absolute inset-0" />
    </div>
  );
}
