import { useTranslation } from 'react-i18next';

/**
 * `onItemClick(item)` makes each row a clickable deep-link target.
 * When provided, rows render as `<button>` so they're keyboard-accessible
 * and get a hover affordance via CSS. `label(item)` is the text a row shows
 * (the item's name by default); the click still gets the item itself.
 * `segments` ({ order, colors, label }) splits a bar whose item has `types`
 * ({ type: count }) into one part per type, in `order`, with a legend of the
 * types shown below the bars.
 */
function BarFill({ d, maxVal, color, segments }) {
  const width = `${(d.count / maxVal) * 100}%`;
  const parts = segments && d.types
    ? segments.order.filter((k) => d.types[k] > 0).map((k) => [k, d.types[k]])
    : null;
  if (!parts || parts.length === 0) {
    return <div className="hbar-fill" style={{ width, background: color }} />;
  }
  return (
    <div className="hbar-fill hbar-fill--split" style={{ width }}>
      {parts.map(([k, n]) => (
        <span
          key={k}
          className="hbar-part"
          style={{ flexGrow: n, background: segments.colors[k] || color }}
          title={`${segments.label(k)}: ${n}`}
        />
      ))}
    </div>
  );
}

function HBarChart({ data, colors, maxItems = 12, onItemClick, label = (d) => d.name, segments }) {
  const { t } = useTranslation();
  if (!data || data.length === 0) return <p className="stats-empty">{t('statistics.noDataYet')}</p>;
  const items  = data.slice(0, maxItems);
  const maxVal = Math.max(...items.map(d => d.count), 1);
  const clickable = typeof onItemClick === 'function';
  const legend = segments
    ? segments.order.filter((k) => items.some((d) => d.types?.[k] > 0))
    : [];

  return (
    <div className="hbar-chart">
      {items.map((d, i) => {
        const inner = (
          <>
            <span className="hbar-label" title={label(d)}>{label(d)}</span>
            <div className="hbar-track">
              <BarFill
                d={d}
                maxVal={maxVal}
                segments={segments}
                color={Array.isArray(colors)
                  ? (colors[i % colors.length] || '#7A1E2D')
                  : (colors || '#7A1E2D')}
              />
            </div>
            <span className="hbar-count">{d.count}</span>
          </>
        );
        return clickable ? (
          <button
            key={i}
            type="button"
            className="hbar-row hbar-row--clickable"
            onClick={() => onItemClick(d)}
          >
            {inner}
          </button>
        ) : (
          <div key={i} className="hbar-row">{inner}</div>
        );
      })}
      {legend.length > 0 && (
        <div className="consumption-legend hbar-legend">
          {legend.map((k) => (
            <span key={k} className="consumption-legend-item">
              <span className="consumption-dot" style={{ background: segments.colors[k] }} />
              {segments.label(k)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default HBarChart;
