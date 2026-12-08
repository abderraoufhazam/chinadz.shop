// ===== إعدادات الدخول عبر Google (OAuth) =====
// املأ القيمتين بعد إنشاء OAuth Client في Google Cloud Console:
//   https://console.cloud.google.com/apis/credentials
// Redirect URI المسجّل يجب أن يكون:  BASE_URL + /api/auth/google/callback
export const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || ''
export const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || ''

// نطاق التطبيق (بدون / في النهاية).
// محليًا: http://localhost:3000
// عند النشر على دومينك: https://دومينك.com
export const BASE_URL = process.env.BASE_URL || 'http://localhost:3000'
