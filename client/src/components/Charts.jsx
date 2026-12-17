// رسوم بيانية خفيفة (SVG/CSS) دون مكتبات خارجية
export function Donut({ data }) {
  const total = data.reduce((s, d) => s + (d.value || 0), 0) || 1
  let acc = 0
  const stops = data.map((d) => {
    const from = (acc / total) * 360
    acc += d.value || 0
    return `${d.color} ${from}deg ${(acc / total) * 360}deg`
  }).join(', ')
  return (
    <div className="donut-wrap">
      <div className="donut" style={{ background: `conic-gradient(${stops})` }}>
        <div className="donut-hole"><b>{data.reduce((s, d) => s + (d.value || 0), 0)}</b></div>
      </div>
      <div className="legend">
        {data.map((d) => (
          <div key={d.label} className="legend-item">
            <span className="dot" style={{ background: d.color }} />
            <span className="lg-label">{d.label}</span>
            <b>{d.value}</b>
          </div>
        ))}
      </div>
    </div>
  )
}

export function BarList({ data, color = '#2563eb' }) {
  const max = Math.max(1, ...data.map((d) => d.value || 0))
  return (
    <div className="barlist">
      {data.length === 0 && <div className="muted small" style={{ padding: '0.5rem 0' }}>لا بيانات</div>}
      {data.map((d) => (
        <div key={d.label} className="bar-row">
          <span className="bar-label">{d.label}</span>
          <div className="bar-track"><div className="bar-fill" style={{ width: `${((d.value || 0) / max) * 100}%`, background: d.color || color }} /></div>
          <b className="bar-val">{d.value}</b>
        </div>
      ))}
    </div>
  )
}

export function LineChart({ points, color = '#2563eb' }) {
  if (!points || points.length < 2) return <div className="muted small" style={{ padding: '0.5rem 0' }}>بيانات غير كافية</div>
  const w = 100, h = 40
  const max = Math.max(1, ...points.map((p) => p.y))
  const pts = points.map((p, i) => `${((i) / (points.length - 1)) * w},${h - (p.y / max) * h}`).join(' ')
  const area = `0,${h} ${pts} ${w},${h}`
  return (
    <div className="linechart-wrap">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="linechart">
        <polygon points={area} fill={color} opacity="0.12" />
        <polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="linechart-x">
        {points.map((p, i) => <span key={i}>{p.x}</span>)}
      </div>
    </div>
  )
}
