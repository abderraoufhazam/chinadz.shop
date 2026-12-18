import { useEffect, useState } from 'react'
import { Routes, Route } from 'react-router-dom'
import api from '../api'
import Track from './Track'

const ROOT_DOMAIN = 'chinadz.shop'

function UnknownSubdomain({ slug }) {
  useEffect(() => {
    document.title = 'نطاق فرعي غير مسجل — ChinaDz'
  }, [])
  return (
    <div className="trk-page">
      <div className="trk-wrap">
        <div className="trk-card sub-unknown">
          <div className="sub-unknown-ico">🌐</div>
          <h2>هذا النطاق الفرعي غير مسجل</h2>
          <div className="sub-unknown-host" dir="ltr">{slug}.{ROOT_DOMAIN}</div>
          <p className="muted">النطاق الفرعي غير مرتبط بأي مكتب على منصة ChinaDz. إذا كنت تبحث عن شحنتك، استخدم الموقع الرئيسي.</p>
          <a className="btn primary" href="https://www.chinadz.shop/track">تتبع شحنتك من الموقع الرئيسي</a>
        </div>
        <footer className="trk-foot">ChinaDz — منصة شحن السلع من الصين إلى الجزائر</footer>
      </div>
    </div>
  )
}

// وضع النطاق الفرعي: صفحة عامة لتتبع شحنات مكتب واحد فقط (هوية المكتب من الخادم عبر Host)
export default function SubdomainApp({ slug }) {
  const [state, setState] = useState({ loading: true, office: null, unknown: false, error: false })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true, error: false }))
    api.get('/public/office').then((r) => {
      if (!alive) return
      if (r.data && r.data.office) setState({ loading: false, office: r.data.office, unknown: false, error: false })
      else setState({ loading: false, office: null, unknown: true, error: false })
    }).catch((e) => {
      if (!alive) return
      if (e?.response?.status === 404) setState({ loading: false, office: null, unknown: true, error: false })
      else setState({ loading: false, office: null, unknown: false, error: true })
    })
    return () => { alive = false }
  }, [tick])

  if (state.loading) return <div className="loading-screen">جاري التحميل…</div>
  if (state.unknown) return <UnknownSubdomain slug={slug} />
  if (state.error || !state.office) {
    return (
      <div className="trk-page">
        <div className="trk-wrap">
          <div className="trk-card sub-unknown">
            <div className="sub-unknown-ico">⚠️</div>
            <h2>تعذر الاتصال بالخادم</h2>
            <p className="muted">تحقق من اتصالك بالإنترنت ثم أعد المحاولة.</p>
            <button className="btn primary" onClick={() => setTick((t) => t + 1)}>🔄 إعادة المحاولة</button>
          </div>
          <footer className="trk-foot">ChinaDz — منصة شحن السلع من الصين إلى الجزائر</footer>
        </div>
      </div>
    )
  }

  return (
    <Routes>
      <Route path="/track/:code" element={<Track preloadedOffice={state.office} scoped />} />
      <Route path="/*" element={<Track preloadedOffice={state.office} scoped />} />
    </Routes>
  )
}
