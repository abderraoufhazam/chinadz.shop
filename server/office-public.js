// حقول الهوية العامة فقط (تُستخدم في التتبع العام وعلى النطاقات الفرعية)
// لا تُضاف هنا أي بيانات داخلية (office_id / بريد / هاتف مدير / اشتراك ...)
export const PUBLIC_OFFICE_COLS = 'name, logo, phone, brand_primary, brand_secondary, brand_cover, brand_welcome, brand_show_contact, brand_whatsapp, brand_address'

export function publicOffice(o) {
  if (!o) return null
  return {
    name: o.name || '',
    logo: o.logo || null,
    primary: o.brand_primary || null,
    secondary: o.brand_secondary || null,
    cover: o.brand_cover || null,
    welcome: o.brand_welcome || null,
    contact: o.brand_show_contact ? {
      phone: o.phone || null,
      whatsapp: o.brand_whatsapp || null,
      address: o.brand_address || null
    } : null
  }
}
