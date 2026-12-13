# دليل نشر مسار إكس على Vercel — الفرونت على Vercel والباك إند على سيرفرك

### الإصدار: v2.7.8 — الفرونت كامل المميزات (تحليلات + مراقبة + أداء + كرون)

**البنية النهائية المستهدفة:**

| الرابط | يخدم | أين يعمل |
|---|---|---|
| `https://msarex.com` + `www` | الفرونت (تطبيق العميل) | **Vercel** (عالمي، CDN، SSL تلقائي) |
| `https://api.msarex.com` | الباك إند API | سيرفرك `169.58.114.92` (حاوية masarx-app) |

> لماذا الفصل؟ الفرونت على Vercel يعطيك: CDN عالمي قرب المستخدم، نشر تلقائي من GitHub، بيئات معاينة لكل فرع، تحليلات زيارات، قياس أداء حقيقي (Core Web Vitals)، سجلات ومراقبة، وحماية DDoS — بدون أي عبء على سيرفرك. سيرفرك يبقى للباك إند وقاعدة البيانات فقط.

**كيف يتواصل الفرونت مع الباك إند؟** الفرونت لا ينادي الباك إند مباشرة من المتصفح أبداً — كل النداءات تمر عبر مسار `/api/proxy/*` داخل Vercel (دالة Serverless) الذي يوجّهها إلى `BACKEND_URL` (سرك بالكامل، لا CORS، ولا يظهر عنوان سيرفرك في المتصفح).

---

## الجزء 1 — تجهيز مستودع GitHub نظيف (مرة واحدة)

1. أنشئ مستودعاً **خاصاً** (Private) في github.com باسم `masarx-front`
2. ارفع مشروع الفرونت من حزمة `masarx-front-production.zip`:
   ```bash
   mkdir masarx-front && cd masarx-front
   unzip ~/masarx-front-production.zip
   git init && git add . && git commit -m "Masar X front v2.7.8"
   git remote add origin https://github.com/<حسابك>/masarx-front.git
   git push -u origin main
   ```
3. **مهم:** لا ترفع ملفات `.env` الحقيقية ولا حزم zip — الحزمة الجاهزة أصلاً لا تتضمنها، ومستودع GitHub سيبقى نظيفاً (ملفات `example/demo/real` فقط كمرجع).

## الجزء 2 — إنشاء مشروع Vercel واستيراده (5 دقائق)

1. سجّل في **vercel.com** بحساب GitHub (خطة Hobby المجانية تكفي للبداية)
2. اضغط **Add New → Project** → اختر مستودع `masarx-front` → **Import**
3. Vercel سيكتشف تلقائياً: Framework = Next.js، Build = `next build` — **لا تغيّر شيئاً**
4. **قبل الضغط على Deploy** افتح قسم **Environment Variables** وأضف المتغيرات (انظر الجزء 3)
5. اضغط **Deploy** — أول بناء يستغرق 2-4 دقائق
6. ستحصل على رابط تجريبي فوري مثل `masarx-front-xxx.vercel.app` — جرّبه!

### الطريقة البديلة: CLI (بدلاً من الموقع)
```bash
npm i -g vercel
cd masarx-front
vercel login
vercel          # معاينة
vercel --prod   # إنتاج
```

## الجزء 3 — متغيرات البيئة: ما هي وأين تضعها بالضبط

**المكان:** لوحة Vercel → مشروعك → **Settings → Environment Variables** — أو أثناء الاستيراد أول مرة.
**لأي بيئة؟** علّم الخانات الثلاث: **Production + Preview + Development** (لكل متغير).

| المتغير | القيمة | ملاحظات |
|---|---|---|
| `BACKEND_URL` | `https://api.msarex.com` | **الباك إند منشور وحي الآن** — سري، يقرأه البروكسي فقط، لا يظهر للمتصفح |
| `NEXT_PUBLIC_API_MODE` | `real` | يفعّل الاتصال الحقيقي (وليس التجريبي) |
| `NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY` | `pk_test_nswK...` (وعند الإطلاق `pk_live_...`) | **يُخبز وقت البناء** — تغييره يستلزم Redeploy |
| `NEXT_PUBLIC_APP_URL` | `https://msarex.com` | لروابط المشاركة/OpenGraph الصحيحة |
| `CRON_SECRET` | نص عشوائي مثل `openssl rand -hex 24` (اختياري) | يحمي مسار فحص الصحة `/api/cron/health` من العامة |

**بعد أي تعديل على المتغيرات:** Vercel → Deployments → أحدث نشر → قائمة ⋯ → **Redeploy** (للمتغيرات العامة مثل مفتاح ميسر، إعادة النشر إلزامية لأنها تُدمج في الحزمة).

**مفاتيح لا توضع في Vercel إطلاقاً:** `MOYASAR_SECRET_KEY` (sk_) وكل أسرار الباك إند تبقى في `~/msarx/.env` على سيرفرك فقط.

## الجزء 4 — ربط النطاق msarex.com بـVercel

1. **في Namecheap:** Domain List → `msarex.com` → Manage → **Advanced DNS** → أضف/عدّل:

| النوع | Host | القيمة | TTL |
|---|---|---|---|
| **A Record** | `@` | `76.76.21.21` | Automatic |
| **CNAME Record** | `www` | `cname.vercel-dns.com` | Automatic |
| **A Record** | `api` | `169.58.114.92` | Automatic |

   (احذف أي سجل `@` قديم يشير إلى `162.255.119.98` — باركينج Namecheap)
   وتأكد من تبويب **Domain** → Nameservers = **Namecheap BasicDNS**

2. **في Vercel:** مشروعك → **Settings → Domains** → **Add** → أدخل `msarex.com` ثم أضف `www.msarex.com` → اجعل `msarex.com` هو Primary. Vercel يصدر شهادة SSL تلقائياً خلال دقائق من انتشار DNS (لا certbot ولا Cloudflare للفرونت).

3. ~~**الباك إند `api.msarex.com`:**~~ **تم بنجاح — الباك إند منشور وحي على `https://api.msarex.com`** (فحص الصحة: postgres/redis/queue/registry كلها ok). لا حاجة لأي خطوة هنا.

4. **نفّذ هذا فقط:** ضع `BACKEND_URL=https://api.msarex.com` في متغيرات Vercel (كما في الجدول أعلاه)، وسجّل الويبهوك لدى ميسر: `https://api.msarex.com/api/v1/webhooks/moyasar` (الشرح الكامل في ملف `MOYASAR_SETUP_AR.md` داخل الحزمة).

## الجزء 5 — مميزات Vercel المفعّلة في مشروعك (وماذا تفعل)

### 5.1 ما هو مفعّل تلقائياً بالكود الحالي (لا تحتاج شيئاً)
| الميزة | الحالة | أين تراها |
|---|---|---|
| **Web Analytics** — زوار، مشاهدات صفحات، مصادر الزيارة، الدول | مكتبة `@vercel/analytics` مدمجة في layout | لوحة Vercel → مشروعك → تبويب **Analytics** (فعّل التبويب مرة واحدة إن طلب) |
| **Speed Insights** — Core Web Vitals حقيقية من مستخدمين فعليين (LCP/INP/CLS) | مكتبة `@vercel/speed-insights` مدمجة | تبويب **Speed Insights** |
| **Observability / Runtime Logs** — سجلات طلبات البروكسي والدوال | مفعّل افتراضياً | تبويب **Logs** (فلترة حسب المسار/الحالة/المدة) |
| **Preview Deployments** — لكل Push لفرع غير main رابط معاينة معزول ببياناته | تلقائي مع GitHub | تبويب **Deployments** + تعليقات Preview |
| **Instant Rollback** — عودة لأي إصدار سابق بضغطة | تلقائي | Deployments → ⋯ → **Promote to Production** |
| **Automatic HTTPS + HTTP/3 + CDN عالمي** | تلقائي | — |
| **Cron فحص صحة الباك إند** — `vercel.json` يشغّل `GET /api/cron/health` يومياً 06:00 UTC يفحص `/ready` عند سيرفرك | مفعّل | تبويب **Crons** + السجلات؛ عند تعيين `CRON_SECRET` يُغلق المسار عن العامة |
| **ترويسات أمان** — HSTS، X-Frame-Options، nosniff، Referrer-Policy، Permissions-Policy | في `next.config.ts` | — |
| **منطقة fra1 (فرانكفورت)** — أقرب منطقة لمستخدمي الخليج | في `vercel.json` (`regions`) | — |
| **مهلة البروكسي 30 ثانية** | في `vercel.json` (`functions.maxDuration`) | — |

### 5.2 ما تستطيع تفعيله من اللوحة (اختياري، بنقرة)
| الميزة | الفائدة | كيف |
|---|---|---|
| **Deployment Protection** | حماية روابط المعاينة بكلمة مرور/تسجيل دخول | Settings → Deployment Protection → Vercel Authentication |
| **Skew Protection** | منع تعارض الإصدارات أثناء النشر (المستخدم القديم يحمّل chunks قديمة بسلاسة) | Settings → Skew Protection → Enable |
| **Webhook للنشر** | إشعار Slack/Telegram عند نجاح/فشل أي نشر | Settings → Webhooks |
| **Git Integration** | كل Push لـmain = نشر إنتاج تلقائي | مفعّل تلقائياً عند الاستيراد من GitHub |
| **Comments** | تعليقات مراجعة على روابط المعاينة للفريق | تبويب Comments |
| **Pause Project** | إيقاف مؤقت للنشر التلقائي أثناء صيانة الباك إند | Settings → General → Pause |

### 5.3 مميزات الخطط المدفوعة (Pro = 20$/شهر، عند النمو)
- **Vercel Firewall + Rate Limiting** — حماية متقدمة ضد إساءة الاستخدام
- **Log Drains** — تصدير السجلات لنظام خارجي
- **Team Collaboration** — أدوار وصلاحيات للفريق
- **Concurrent Builds** أكثر + مدة دوال أطول (حالياً Hobby: دقيقة كحد أقصى لكل دالة — كافية تماماً للبروكسي)
- **Advanced Analytics** (مسارات، أحداث مخصصة)

## الجزء 6 — أوامر التشغيل اليومية

```bash
# نشر إنتاج يدوي (بدون Git)
vercel --prod

# متغيرات البيئة عبر CLI
vercel env add BACKEND_URL production
vercel env ls

# سحب متغيرات البيئة محلياً للتطوير
vercel env pull .env.local

# سجل تشغيل حي
vercel logs [deployment-url]
```

## الجزء 7 — قائمة التحقق النهائية بعد النشر

| # | الفحص | المتوقع |
|---|---|---|
| 1 | فتح `https://msarex.com` | صفحة الدخول بشعار MW |
| 2 | تسجيل دخول `0501234567` + OTP | لوحة التحكم تعمل (البروكسي يصل سيرفرك) |
| 3 | Vercel → Logs أثناء الدخول | طلبات `/api/proxy/*` كلها 200 |
| 4 | Vercel → Analytics | يبدأ تسجيل الزيارات خلال ساعة |
| 5 | Vercel → Crons | أول تشغيل لفحص الصحة يظهر ok |
| 6 | شحن محفظة 50 ر.س (بطاقة اختبار) | 3DS ثم إضافة الرصيد |
| 7 | `nslookup msarex.com` | 76.76.21.21 (Vercel) |
| 8 | `https://api.msarex.com/ready` | `{"status":"ok",...}` |

## الجزء 8 — التحويل للمباشر (Live) عند الجاهزية

1. لوحة ميسر → أنشئ `pk_live_...` و`sk_live_...`
2. **Vercel:** Settings → Environment Variables → حدّث `NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY` إلى pk_live → **Redeploy** (إلزامي — المفتاح يُخبز وقت البناء)
3. **سيرفرك:** `~/msarx/.env` → `MOYASAR_SECRET_KEY=sk_live_...` ثم `cd ~/msarx && docker compose -f docker-compose.prod.yml up -d app`
4. أعد تسجيل الويبهوك لدى ميسر على النطاق الرسمي
5. Apple Pay: يتطلب توثيق النطاق `msarex.com` من لوحة ميسر (يعمل الآن بعد HTTPS)

---

## ملاحظات تقنية للدمج

- **ملف `vercel.json`** (مرفق في الحزمة): المنطقة fra1، كرون الصحة اليومي، مهلة البروكسي 30s
- **`next.config.ts`**: يتعرف على Vercel تلقائياً (`process.env.VERCEL`) ويتخطى وضع standalone الخاص بالدوكر — نفس الكود يعمل في المكانين بلا تعديل
- **سكربت البناء**: `prepare-standalone.mjs` يخرج بأمان على Vercel (يتخطى نفسه) ويشتغل كاملاً في بناء الدوكر
- **حزمتا Vercel المثبتتان**: `@vercel/analytics@2` و`@vercel/speed-insights@2` — تعملان في الإنتاج تلقائياً، وفي التطوير المحلي تصبحان وضع Debug بدون إرسال
- **PWA كامل يعمل على Vercel**: manifest + service worker + أيقونة الإشعارات `/icons/icon-192.png` (أُضيفت)
