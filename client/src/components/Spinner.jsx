/** Loading indicator. `full` centers it in the viewport for first-paint splash. */
export default function Spinner({ full = false, label = 'Loading…' }) {
  return (
    <div className={full ? 'spinner-full' : 'spinner-inline'}>
      <div className="spinner" />
      {label && <span className="spinner-label">{label}</span>}
    </div>
  );
}
