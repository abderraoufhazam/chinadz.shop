// التحقق من صورة مُرسلة كـ data URL: النوع + الحجم + بصمة الملف (magic bytes)
// مشترك بين الهوية التجارية ورفع الصور (شعار/غلاف/صور الشحنات والمراحل/صور الجوازات)
export function validateImage(dataUrl, maxBytes, label = 'الصورة') {
  const s = String(dataUrl || '')
  const m = s.match(/^data:(image\/(png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/)
  if (!m) return { error: `صيغة الصورة غير مدعومة (${label}) — استخدم PNG أو JPG أو WebP أو GIF فقط` }
  const mime = m[1] === 'image/jpg' ? 'image/jpeg' : m[1]
  const buf = Buffer.from(m[3], 'base64')
  if (!buf.length) return { error: `الصورة فارغة (${label})` }
  if (buf.length > maxBytes) return { error: `حجم الصورة كبير جدًا (${label}) — الحد ${Math.round(maxBytes / 1024 / 1024)} م.ب` }
  const ascii = (a, b) => buf.subarray(a, b).toString('ascii')
  const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
  const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  const isGif = buf.length > 6 && /^GIF8[79]a$/.test(ascii(0, 6))
  const isWebp = buf.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
  const ok = (mime === 'image/png' && isPng) || (mime === 'image/jpeg' && isJpg) || (mime === 'image/gif' && isGif) || (mime === 'image/webp' && isWebp)
  if (!ok) return { error: `الملف ليس صورة صالحة (${label})` }
  return { ok: true, mime, buffer: buf }
}
