# مسار إكس — حزمة الفرونت إند الإنتاجية (v2.7.8)

> **الباك إند منشور وحي على:** `https://api.msarex.com` — كل ما تبقى هو نشر هذه الحزمة على Vercel.

## محتويات الحزمة

| الملف/المجلد | الوصف |
|---|---|
| `src/` + `public/` | كود التطبيق الكامل (Next.js 16 + TypeScript + Tailwind 4 + shadcn/ui) |
| `vercel.json` | إعدادات Vercel: منطقة fra1، كرون فحص الصحة اليومي، مهلة البروكسي 30s |
| `.env.example` / `.env.real` / `.env.demo` | قوالب متغيرات البيئة للمرجع (لا تحتوي أسراراً) |
| `MSAREX_VERCEL_DEPLOY_GUIDE_AR.md` | **دليل النشر على Vercel خطوة بخطوة — ابدأ من هنا** |
| `MOYASAR_SETUP_AR.md` | دليل ميسر: الويبهوك، بطاقات الاختبار، التحويل للمباشر |
| `Dockerfile` + `docker-compose.front.yml` | نشر بديل بالدوكر على سيرفرك إن أردت (اختياري) |

## البدء السريع (3 خطوات)

```bash
# 1) فك الحزمة ورفعها لمستودع GitHub خاص
mkdir masarx-front && cd masarx-front
unzip masarx-front-production.zip
git init && git add . && git commit -m "Masar X front v2.7.8"
git remote add origin https://github.com/<حسابك>/masarx-front.git
git push -u origin main

# 2) في vercel.com: Add New → Project → استورد masarx-front
#    وأضف متغيرات البيئة (الجدول أدناه) قبل الضغط على Deploy

# 3) اربط النطاق msarex.com من Settings → Domains
```

## متغيرات البيئة في Vercel (الإنتاج)

| المتغير | القيمة |
|---|---|
| `BACKEND_URL` | `https://api.msarex.com` |
| `NEXT_PUBLIC_API_MODE` | `real` |
| `NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY` | `pk_test_nswK4caZJPSQDFMyu2rWsHAFWiaou2mDKAsy2EcW` |
| `NEXT_PUBLIC_APP_URL` | `https://msarex.com` (بعد ربط النطاق) |
| `CRON_SECRET` | قيمة عشوائية مثل `openssl rand -hex 24` (اختياري) |

## تشغيل محلي (للتطوير)

```bash
bun install        # أو npm install
cp .env.real .env  # ثم عدّل إن أردت
bun run dev        # أو npm run dev → http://localhost:3000
```

## بعد النشر — لا تنسَ

1. **تسجيل ويبهوك ميسر** (إلزامي لشحن المحفظة تلقائياً): `https://api.msarex.com/api/v1/webhooks/moyasar` مع حدث `payment_paid` — الشرح الكامل في `MOYASAR_SETUP_AR.md`
2. **اختبار الدخول:** جوال `0501234567` + OTP `123456`
3. **اختبار الدفع:** بطاقة `4111111111111111` / `01/30` / CVC `111`

## أمان

- لا ترفع ملف `.env` حقيقياً لمستودع GitHub أبداً
- مفتاح ميسر السري (`sk_`) يعيش في الباك إند فقط (`~/msarx/.env` على السيرفر) — لا يوضع في Vercel إطلاقاً
- كل اتصالات المتصفح بالباك إند تمر عبر `/api/proxy/*` (Serverless) — عنوان السيرفر لا يظهر للمتصفح
