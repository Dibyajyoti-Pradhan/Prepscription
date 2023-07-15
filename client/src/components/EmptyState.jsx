/** Reusable empty-state block for lists with no rows. */
export default function EmptyState({ title, children }) {
  return (
    <div className="empty">
      {title && <div className="empty-title">{title}</div>}
      {children}
    </div>
  );
}
