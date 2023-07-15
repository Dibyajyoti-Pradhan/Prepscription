/** Page topbar matching the original markup: title + subtitle on the left,
 *  action buttons (`.topbar-actions`) on the right. */
export default function Topbar({ title, subtitle, actions }) {
  return (
    <div className="topbar">
      <div>
        <h1>{title}</h1>
        {subtitle && <div className="subtitle">{subtitle}</div>}
      </div>
      {actions && <div className="topbar-actions">{actions}</div>}
    </div>
  );
}
