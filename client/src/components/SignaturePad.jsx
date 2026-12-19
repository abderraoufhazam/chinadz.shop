import { useEffect, useRef, useState } from 'react'

// لوحة توقيع بإصبع/فأرة — تُخرج صورة PNG (data URL) عند وجود رسم فعلي
export default function SignaturePad({ onChange, disabled = false, height = 220 }) {
  const wrapRef = useRef(null)
  const canvasRef = useRef(null)
  const drawing = useRef(false)
  const last = useRef(null)
  const [hasInk, setHasInk] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    const setup = () => {
      const rect = wrap.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(1, Math.round(rect.width || 300))
      let snapshot = null
      try { if (canvas.width > 0 && canvas.height > 0) snapshot = canvas.toDataURL('image/png') } catch {}
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(height * dpr)
      canvas.style.width = w + 'px'
      canvas.style.height = height + 'px'
      const ctx = canvas.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = '#0f172a'
      ctx.lineWidth = 2.8
      if (snapshot && snapshot.length > 100) {
        const img = new Image()
        img.onload = () => { try { ctx.drawImage(img, 0, 0, w, height) } catch {} }
        img.src = snapshot
      }
    }
    setup()
    const onResize = () => setup()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [height])

  const pos = (e) => {
    const rect = canvasRef.current.getBoundingClientRect()
    return { x: (e.clientX || 0) - rect.left, y: (e.clientY || 0) - rect.top }
  }

  const start = (e) => {
    if (disabled) return
    try { e.preventDefault() } catch {}
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch {}
    drawing.current = true
    last.current = pos(e)
    const ctx = canvasRef.current.getContext('2d')
    ctx.beginPath()
    ctx.arc(last.current.x, last.current.y, 1.4, 0, Math.PI * 2)
    ctx.fillStyle = '#0f172a'
    ctx.fill()
  }

  const move = (e) => {
    if (!drawing.current || disabled) return
    try { e.preventDefault() } catch {}
    const p = pos(e)
    const ctx = canvasRef.current.getContext('2d')
    ctx.beginPath()
    ctx.moveTo(last.current.x, last.current.y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    last.current = p
  }

  const end = (e) => {
    if (!drawing.current) return
    drawing.current = false
    try { e.currentTarget.releasePointerCapture?.(e.pointerId) } catch {}
    const canvas = canvasRef.current
    try {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let ink = 0
      for (let i = 3; i < data.length; i += 4) { if (data[i] > 20) { ink++; if (ink > 40) break } }
      if (ink > 40) {
        setHasInk(true)
        onChange && onChange(canvas.toDataURL('image/png'))
      } else {
        setHasInk(false)
        onChange && onChange(null)
      }
    } catch {
      setHasInk(true)
      onChange && onChange(canvas.toDataURL('image/png'))
    }
  }

  const clear = () => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.restore()
    setHasInk(false)
    onChange && onChange(null)
  }

  return (
    <div className="sig-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className="sig-canvas"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onPointerLeave={(e) => { if (drawing.current) end(e) }}
        aria-label="مساحة التوقيع"
      />
      {!hasInk && <div className="sig-placeholder">✍️ وقّع هنا بإصبعك (أو بالفأرة)</div>}
      <button type="button" className="btn sm sig-clear" onClick={clear} disabled={disabled}>↺ مسح التوقيع</button>
    </div>
  )
}
