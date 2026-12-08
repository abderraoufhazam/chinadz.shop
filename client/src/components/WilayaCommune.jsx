import { WILAYAS, COMMUNES } from '../data/algeria'
import { Field } from './ui'

export default function WilayaCommune({ wilaya, commune, onWilaya, onCommune, wilayaLabel = 'الولاية', communeLabel = 'البلدية' }) {
  const wilayaCode = WILAYAS.find((w) => w.name === wilaya)?.code
  const communes = wilayaCode ? (COMMUNES[wilayaCode] || []) : []
  return (
    <>
      <Field label={wilayaLabel}>
        <select className="input" value={wilaya || ''} onChange={(e) => { onWilaya(e.target.value); onCommune('') }}>
          <option value="">اختر الولاية…</option>
          {WILAYAS.map((w) => <option key={w.code} value={w.name}>{w.name}</option>)}
        </select>
      </Field>
      <Field label={communeLabel}>
        <select className="input" value={commune || ''} onChange={(e) => onCommune(e.target.value)} disabled={!wilaya}>
          <option value="">اختر البلدية…</option>
          {communes.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </Field>
    </>
  )
}
