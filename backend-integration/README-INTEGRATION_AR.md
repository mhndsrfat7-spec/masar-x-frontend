# ════════════════════════════════════════════════════════════════════
# حزمة دمج الباك إند — مسار إكس (Masar X)
# السيرفر: 169.58.114.92 (Contabo) — النشر بأمر واحد
# ════════════════════════════════════════════════════════════════════

## ما هذه الحزمة؟

كل ما يلزم لنشر الباك إند (الموجود في `~/msarx` على سيرفرك) على النطاق
**api.msarex.com** بشهادة SSL — **بأمر واحد** — مع **عزل كامل** عن
مشاريعك الأخرى (tawfir، fsateen، drivfyn، wafir، wafir2، hotel، portfolio).

```
المستخدم / Vercel (الفرونت)
   │ HTTPS
   ▼
nginx المضيف (80/443) — مشترك بين كل المشاريع، عزل بـ server_name
   └─ api.msarex.com → 127.0.0.1:8083
                        └─ masarx-app (حاوية)
                             ├─ masarx-postgres (بلا أي منفذ خارجي)
                             └─ masarx-redis    (بلا أي منفذ خارجي)
                             [شبكة masarx-net خاصة]

ميسر ──(ويبهوك payment_paid)──► https://api.msarex.com/api/v1/webhooks/moyasar
```

---

## القسم 1 — سجلات Namecheap (تحقق منها أولاً)

**namecheap.com ← Domain List ← msarex.com ← Manage ← Advanced DNS**

الجدول النهائي المطلوب (3 سجلات):

| # | النوع | Host | القيمة | يخدم |
|---|---|---|---|---|
| 1 | **A Record** | `@` | `76.76.21.21` | msarex.com ← **Vercel** (الفرونت) |
| 2 | **CNAME Record** | `www` | `cname.vercel-dns.com` | www ← Vercel |
| 3 | **A Record** | `api` | `169.58.114.92` | api.msarex.com ← **هذا السيرفر** |

- ذكرتَ أنك أضفت السيرفر الجديد — تحقق أن سجل `api` قيمته بالضبط
  `169.58.114.92` (وليس القيمة القديمة 185.211.5.19)
- تبويب **Domain** ← Nameservers = **Namecheap BasicDNS**
- التحقق من جهازك: `nslookup api.msarex.com` ← يجب أن يظهر 169.58.114.92

> إن كان نطاقك فعلياً مختلفاً (مثلاً masarx.com) فلا مشكلة — مرر
> `--domain api.نطاقك.com` لسكربت النشر وسيتكيف كل شيء تلقائياً.

---

## القسم 2 — النشر بأمر واحد

### 2.1 ارفع الحزمة للسيرفر (مرة واحدة)

من جهازك (ويندوز):
```
scp masarx-backend-integration.zip root@169.58.114.92:/root/msarx/
```

### 2.2 فك الضغط وشغّل

```bash
ssh root@169.58.114.92
cd /root/msarx
unzip -o masarx-backend-integration.zip
cd masarx-backend-integration

bash deploy.sh --email بريدك@msarex.com
```

**هذا كل شيء.** السكربت ينفذ 11 خطوة متسلسلة (انظر القسم 3) وينتهي
بتحقق شامل من 14 فحصاً + قائمة الخطوات المتبقية في لوحات خارجية.

### 2.3 خيارات السكربت (اختيارية — الافتراضيات صحيحة)

| الخيار | الافتراضي | الوصف |
|---|---|---|
| `--email` | (إلزامي) | بريد شهادة Let's Encrypt |
| `--dir` | `/root/msarx` | مجلد كود الباك إند |
| `--domain` | `api.msarex.com` | نطاق الـAPI |
| `--skip-dns` | — | تجاوز فحص DNS (تجارب فقط) |

آمن لإعادة التشغيل أي عدد من المرات (idempotent): كل خطوة تتحقق قبل
أن تنفذ، وكل تعديل يأخذ نسخة احتياطية بامتداد `.bak.التاريخ`.

---

## القسم 3 — ماذا يفعل deploy.sh بالضبط؟ (شفافية كاملة)

| # | الخطوة | ماذا تلمس؟ |
|---|---|---|
| 0 | فحص البيئة: root، docker، الملفات، عنوان السيرفر | لا شيء |
| 1 | فحص التعارض: 8083 حر؟ 80/443 لمن؟ أسماء الحاويات؟ | لا شيء (يفشل مبكراً لو تعارض) |
| 2 | فحص DNS: api.msarex.com → 169.58.114.92؟ | لا شيء |
| 3 | نسخ `docker-compose.msarex-edge.yml` | ملف جديد في `~/msarx` فقط |
| 4 | `docker compose up -d --build app` | حاويات masarx-* فقط |
| 5 | انتظار `/ready` | لا شيء |
| 6 | `run --rm init`: إنشاء الجداول + البذور | قاعدة بيانات masarx فقط |
| 7 | تثبيت nginx المضيف (إن لم يوجد) + بلوك HTTP + السنيبت | ملفا nginx جديدان باسم msarex |
| 8 | شهادة SSL + استبدال البلوك بنسخة HTTPS + reload | مجلد letsencrypt + البلوك نفسه |
| 9 | ضبط 3 أسطر في `.env` (روابط 3DS والويبهوك) | `.env` مع نسخة احتياطية |
| 10 | إعادة إنشاء حاوية التطبيق لتلتقط المتغيرات | masarx-app فقط |
| 11 | التحقق النهائي (14 فحصاً — منها أن بقية حاوياتك تعمل) | لا شيء |

### ملفات النظام التي تُضاف (وكلها بأسماء msarex — سهل الحذف)

```
/root/msarx/docker-compose.msarex-edge.yml        طبقة الحافة
/etc/nginx/conf.d/msarex-api.conf                 بلوك النطاق
/etc/nginx/snippets/msarex-proxy.params           معاملات البروكسي
/etc/letsencrypt/live/api.msarex.com/             الشهادة (تتجدد تلقائياً)
```

---

## القسم 4 — العزل عن بقية المشاريع (أهم قسم)

### 4.1 لماذا لا يحدث أي تعارض؟

| الجانب | الوضع |
|---|---|
| **أسماء الحاويات** | `masarx-app` و`masarx-postgres` و`masarx-redis` — لا مشروع عندك يستخدم هذه الأسماء |
| **شبكة دوكر** | `masarx-net` خاصة بالكامل — معزولة عن شبكات tawfir/fsateen/... |
| **منافذ قاعدة البيانات** | postgres وredis **لا ينشران أي منفذ على السيرفر إطلاقاً** (تصميم الأصل) — خلافاً لبعض مشاريعك التي تنشر 543x/638x |
| **المنفذ المخصص الوحيد** | **8083** فقط (حاوية التطبيق) — لا مشروع عندك يستخدمه |
| **80 و443** | يديرهما **nginx المضيف** بعزل `server_name`: بلوكنا يعمل فقط للنطاق api.msarex.com، وأي طلب آخر (نطاقات/IP بقية المشاريع) لا يمر عبره إطلاقاً |
| **ملفات الإعداد** | ملفان جديدان باسم msarex في conf.d — لا يعدّل أي ملف إعداد قائم |
| **أسماء مناطق rate-limit** | بادئة `msarex_` — لن تتضارب مع أي مشروع يضيف حدوداً مستقبلاً |

### 4.2 تعطيل nginx وcertbot الداخليين — لماذا؟

الكود الأصلي يحتوي خدمتي `nginx` و`certbot` داخل docker-compose (كانت
تخطط لاحتكر 80/443). على سيرفرك متعدد المشاريع هذا غير مناسب، لذا:

- `docker-compose.msarex-edge.yml` **يعطلهما** عبر profiles (لا يحذفهما ولا يعدل الملف الأصلي)
- الحافة العامة = nginx المضيف (النمط القياسي للسيرفرات متعددة المشاريع)
- الشهادة = certbot المضيف مع **تجديد تلقائي** (systemd timer مثبت مع الحزمة)
- منفذا 8084/8443 اللذان عدّلتهما سابقاً أصبحا غير مستخدمين (الحاويتان معطلتان) — لا بأس بترك تعديلك في الملف

### 4.3 جدول المنافذ على سيرفرك بعد النشر

| المنفذ | صاحبه | ملاحظة |
|---|---|---|
| 80، 443 | nginx المضيف (مشترك) | يخدم api.msarex.com + أي مشروع مستقبلاً |
| 8083 | masarx-app | المنفذ المخصص الوحيد لمسار إكس |
| 3000-8001 وغيرها | مشاريعك الحالية | لم تُمس |

---

## القسم 5 — بعد نجاح النشر (خطوات لوحات خارجية)

### 5.1 لوحة Vercel (الفرونت)

Settings ← Environment Variables ← أضف/حدّث:
```
BACKEND_URL = https://api.msarex.com
NEXT_PUBLIC_API_MODE = real
NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY = pk_test_nswK... (الحالي)
```
ثم Deployments ← أحدث نشر ← ⋯ ← **Redeploy**.
(قبل جهوزية النطاق يمكنك استخدام `http://169.58.114.92:8083` مؤقتاً.)

الدليل الكامل: `MSAREX_VERCEL_DEPLOY_GUIDE_AR.md` (مرفق مع حزمة الفرونت).

### 5.2 لوحة ميسر (الويبهوك)

Developers ← Webhooks ← Add Endpoint:
```
https://api.msarex.com/api/v1/webhooks/moyasar
```
فعّل حدث `payment_paid`. التفاصيل: `moyasar/webhook-setup.md`.

### 5.3 اختبار شامل

1. من التطبيق: تسجيل تاجر جديد برقم جوال — OTP: `123456` (وضع الاختبار)
2. المحفظة ← شحن الرصيد ← 50 ر.س ← بطاقة `4111111111111111` / `01/30` / `111`
3. أكّد صفحة 3DS (كلمة المرور أي شيء) ← الرصيد يُضاف خلال ثوانٍ

---

## القسم 6 — ملاحظات أمنية مهمة (اقرأها قبل الإطلاق التجاري)

1. **أسرار ظهرت في محادثاتنا**: ملف `.env` على سيرفرك (JWT secrets،
   `MOYASAR_SECRET_KEY`، ADMIN_PASSWORD...) لصقته في المحادثة — الأفضل
   قبل الإطلاق توليدها من جديد:
   ```bash
   cd /root/msarx
   # ولّد قيماً جديدة (مثال):
   openssl rand -hex 32   # لكل من JWT_ACCESS_SECRET وJWT_REFRESH_SECRET وSTAFF_*
   openssl rand -hex 24   # لـ POSTGRES_PASSWORD وREDIS_PASSWORD (وحدّث الأمرين في compose بالقيم نفسها)
   # ثم:
   docker compose -f docker-compose.prod.yml -f docker-compose.msarex-edge.yml up -d app
   ```
   ومفتاح ميسر السري يُبدّل من لوحة ميسر (sk_test جديد ثم sk_live عند الإطلاق).
2. **وضع الاختبار مفتوح**: `DEV_OTP_ENABLED=true` يجعل OTP ثابتاً `123456`
   — **إلزامي** جعله `false` عند الإطلاق التجاري (وإلا يستطيع أي أحد
   الدخول بأي رقم). أعد التشغيل بعد التعديل.
3. **تجديد الشهادة تلقائي** (certbot.timer) — لا يلزمك شيء. تحقق السنة:
   `systemctl list-timers | grep certbot`.

---

## القسم 7 — استكشاف المشكلات

| المشكلة | الحل |
|---|---|
| فشل إصدار الشهادة | DNS لم ينتشر (`nslookup api.msarex.com`) أو Contabo Firewall يحجب 80 — فعّله من لوحة Contabo |
| `deploy.sh` يقول المنفذ 8083 مشغول | مشروع آخر استولى عليه — غيّر `8083:3000` في compose + كل `8083` في ملفي nginx إلى منفذ حر (مثل 8093) |
| التطبيق لا يجهز (ليس healthy) | `docker logs masarx-app --tail 50` — غالباً ذاكرة (عندك 67% مستخدمة و317 zombie process — أعد تشغيل السيرفر وقت فراغ: النظام نفسه يطلب restart) |
| فشلت خطوة init | `cd /root/msarx && docker compose -f docker-compose.prod.yml -f docker-compose.msarex-edge.yml run --rm init` وشاهد الخطأ |
| 502 من nginx | الحاوية واقفة: `docker start masarx-app` أو راجع السجلات |
| الدفع لا يضيف الرصيد | الويبهوك غير مسجل عند ميسر (5.2) أو `MOYASAR_CALLBACK_URL` قديم — أعد تشغيل deploy.sh |
| أريد تغيير النطاق لاحقاً | `bash deploy.sh --email بريدك --domain api.النطاق-الجديد.com` بعد تحديث DNS |

---

## القسم 8 — محتويات الحزمة

```
masarx-backend-integration/
├── README-INTEGRATION_AR.md              ← هذا الدليل (ابدأ هنا)
├── deploy.sh                             ← النشر بأمر واحد
├── verify.sh                             ← تحقق مستقل (14 فحصاً)
├── rollback.sh                           ← تراجع آمن عن كل شيء
├── compose/
│   └── docker-compose.msarex-edge.yml    ← طبقة الحافة (تعطيل nginx الداخلي + خدمة init)
├── nginx/
│   ├── msarex-api-http.conf              ← بلوك المرحلة الأولى (HTTP)
│   ├── msarex-api-ssl.conf               ← بلوك المرحلة النهائية (HTTPS)
│   └── msarex-proxy.params               ← معاملات البروكسي المشتركة
├── env/
│   └── backend-env-changes.md            ← ماذا يتغير في .env بالضبط
├── moyasar/
│   └── webhook-setup.md                  ← تسجيل الويبهوك لدى ميسر
└── fallback/
    ├── docker-compose.front.yml          ← خيار بديل: الفرونت على نفس السيرفر (8084)
    └── msarex-front-ssl.conf.snippet     ← بلوك nginx للفرونت في هذا الخيار
```

---

## القسم 9 — قائمة التحقق النهائية

| # | الفحص | المتوقع |
|---|---|---|
| 1 | `bash verify.sh` | صفر [لا] |
| 2 | `https://api.msarex.com/ready` | `{"status":"ok"...}` |
| 3 | `http://api.msarex.com/ready` | 301 |
| 4 | `docker ps` | masarx-app/postgres/redis تعمل + كل حاويات مشاريعك كما كانت |
| 5 | فتح `https://msarex.com` (بعد Vercel) | صفحة دخول مسار إكس |
| 6 | دخول تاجر (OTP 123456) | لوحة التحكم تعمل |
| 7 | شحن محفظة 50 ر.س | 3DS ← إضافة الرصيد فوراً |
| 8 | لوحة ميسر ← Webhook Logs | payment_paid بـ200 |
