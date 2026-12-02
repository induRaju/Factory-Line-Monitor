// Small hand-drawn SVG charts: no chart library needed for a sparkline and a line chart.

type Scale = { min: number; max: number };

function scaleOf(values: number[], limit?: number): Scale {
  const all = limit === undefined ? values : [...values, limit];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const pad = (max - min || 1) * 0.1;
  return { min: min - pad, max: max + pad };
}

function pathFor(values: number[], width: number, height: number, s: Scale): string {
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  return values
    .map((v, i) => {
      const x = i * step;
      const y = height - ((v - s.min) / (s.max - s.min)) * height;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

export function Sparkline({ values, limit, label }: { values: number[]; limit: number; label: string }) {
  const width = 160;
  const height = 36;
  if (values.length < 2) return <div className="sparkline-empty">Waiting for data</div>;
  const s = scaleOf(values, limit);
  const limitY = height - ((limit - s.min) / (s.max - s.min)) * height;
  const over = values[values.length - 1] > limit;
  return (
    <svg className="sparkline" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} preserveAspectRatio="none">
      <line x1={0} x2={width} y1={limitY} y2={limitY} className="limit-line" />
      <path d={pathFor(values, width, height, s)} className={over ? "spark-path over" : "spark-path"} />
    </svg>
  );
}

export function LineChart({
  points,
  limit,
  unit,
  title,
}: {
  points: { ts: string; value: number }[];
  limit: number;
  unit: string;
  title: string;
}) {
  const width = 560;
  const height = 160;
  const left = 40;
  const bottom = 20;
  const plotW = width - left - 8;
  const plotH = height - bottom - 8;
  if (points.length < 2) return <p className="muted">Not enough data yet for {title.toLowerCase()}.</p>;

  const s = scaleOf(points.map((p) => p.value), limit);
  const y = (v: number) => 8 + plotH - ((v - s.min) / (s.max - s.min)) * plotH;
  const ticks = [s.min, (s.min + s.max) / 2, s.max];
  const time = (ts: string) => new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title} chart`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={width - 8} y1={y(t)} y2={y(t)} className="grid-line" />
            <text x={left - 6} y={y(t) + 4} textAnchor="end" className="axis-label">
              {t.toFixed(0)}
            </text>
          </g>
        ))}
        <line x1={left} x2={width - 8} y1={y(limit)} y2={y(limit)} className="limit-line" />
        <text x={width - 10} y={y(limit) - 4} textAnchor="end" className="limit-label">
          limit {limit} {unit}
        </text>
        <g transform={`translate(${left} 8)`}>
          <path d={pathFor(points.map((p) => p.value), plotW, plotH, s)} className="chart-path" />
        </g>
        <text x={left} y={height - 4} className="axis-label">
          {time(points[0].ts)}
        </text>
        <text x={width - 8} y={height - 4} textAnchor="end" className="axis-label">
          {time(points[points.length - 1].ts)}
        </text>
      </svg>
    </figure>
  );
}
