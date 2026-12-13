# مسار إكس — فرونت العميل (النسخة الذهبية الجاهزة للتشغيل)

## 🔌 الباك إند الذهبي — المنفذ 8083

> **تحديث هام:** انتقل الباك إند إلى المنفذ **`8083`** (المنفذ 8082 معطّل). الإعداد مُفعّل مسبقًا في `.env` و`.env.local`:
> ```
> NEXT_PUBLIC_API_MODE=real
> BACKEND_URL=http://185.211.5.19:8083
> ```
> يحتوي الباك إند على **83 نقطة نهاية** موزّعة على 12 وحدة (مصادقة، متجر، شحنات، محفظة، عملاء، فواتير، نزاعات وزن، تكاملات، إشعارات، مدن/ناقلون، رفع ملفات، webhooks).

## 🎯 ما الذي تفعله هذه النسخة (حزمة الإصلاحات الست الكاملة)

طبّقت حزمة الإصلاحات الجذرية بهوية مسار إكس الجديدة (`#0E7A4F`) مع ربط محكم بالباك إند 8083:

### المهمة 1 — عقد بيانات المستخدم الموحّد
- دالة `normalizeUserProfile()` تفك التداخل `{ user: { user, store, wallet } }` من OTP verify / login / auth.me وتدمج كل المرادفات (`nationalId`↔`nationalIdOrIqama`, `shortCode`↔`nationalShortCode`, `crNumber`↔`commercialRegister`…).
- `authApi.updateMe()` يرسل فقط حقول `UpdateProfileSchema` (السلاسل الفارغة تُحذف حتى لا يرفضها Zod) ويحوّل حقول العنوان/المدينة إلى `PATCH /stores/me` بالتوازي مع حل `cityId` من كاش المدن.
- `storesApi.update()` يحوّل السلاسل الفارغة في `vatNumber`/`crNumber`/`whatsappNumber` إلى `undefined` ويحل `cityId` من اسم المدينة.
- `useAuth` يستخدم `normalizeUserProfile` في `acceptSession` / `me` / `completeProfile`.

### المهمة 2 — تجربة الدخول حسب الجهاز + منع الشاشة الفارغة
- `onAuthFailure` في `TokenManager` يمسح الجلسة المنتهية فورًا (لا شاشة رئيسية فارغة).
- `useAuth` يمسح الجلسات الوهمية `demo-*` في الوضع الحقيقي، ويمسح الجلسة عند فشل `auth/me` بـ 401.
- مسارات جديدة: `landing` / `splash` / `onboarding`.
- **للابتوب/الكمبيوتر**: صفحة هبوط احترافية متكاملة (Navbar + Hero + حاسبة أسعار فورية + تتبع مباشر + مميزات + شركاء + فوتر).
- **للهاتف/PWA**: اسبلاش 1.6ث ← ترحيب 3 شاشات (أول مرة فقط) ← تسجيل الدخول.
- دالة `isMobileOrPwaEnvironment()` تكشف PWA مثبّت أو عرض <768px.

### المهمة 3 — الخطوة 3 في التسجيل
- أُزيل حقلا `storeName`/`commercialRegister` من شاشة التسجيل الأولية (يُجمعان لاحقًا من الملف الشخصي).
- زر «حفظ واستكمال التسجيل» معطّل بـ `busy` فقط (لا تعطيل صامت) مع رسائل عربية محددة لكل شرط.
- تحويل الأرقام العربية/الهندية (٠-٩ / ۰-۹) في الجوال وOTP وكلمة المرور عبر `normalizeDigits()`.
- مؤشر قوة كلمة المرور الحي (3 نقاط: 8 خانات + حرف + رقم).
- زر «تخطي الآن» يحفظ الجلسة المطبّعة ويفعّل وضع التقييد.

### المهمة 4 — الحظر القاطع لإنشاء الشحنات قبل التوثيق
- `isProfileComplete()` يفرض: اسم + هوية وطنية (10 أرقام تبدأ بـ1/2) + مدينة + عنوان (+ اسم متجر + سجل تجاري 4–20 رقم للتاجر).
- `getMissingProfileFields()` يعيد الحقول الناقصة تحديدًا.
- `ProfileRestrictionBanner` شريط علوي يعرض الحقول المتبقية.
- `ProfileRestrictionModal` نافذة منبثقة احترافية تظهر عند محاولة إنشاء شحنة من: `CreateShipmentPage` / `QuickActions` / `QuickQuoteWidget`.

### المهمة 5 — إعادة تصميم الملف الشخصي
- بطاقة هوية فاخرة + شارة توثيق (موثّق ✓ / يلزم استكمال).
- شبكة بطاقات إجراءات نظيفة (لا حقول مكشوفة): بيانات شخصية، بيانات متجر (للتاجر)، خصوصية وأمان، إعدادات.
- شاشة فرعية «الخصوصية والأمان» مع زر رجوع.
- 3 نوافذ منبثقة: `PersonalDataModal` (اسم + هوية + مدينة + عنوان)، `StoreDataModal` (متجر + سجل + ضريبي)، `PasswordChangeModal` (`currentPassword` اختياري للحسابات الجديدة — متوافق مع `POST /auth/change-password` في الباك إند).

### المهمة 6 — الترجمات والبناء
- كل المفاتيح الجديدة في `ar.ts`/`en.ts` (landing، onboarding، restriction modal، profilePage الجديد، passRule، auth.errors).
- `npx tsc --noEmit` → صفر أخطاء.
- `npm run build` → نجح كاملًا (Next.js 16.4.3 Turbopack + standalone).

## 🚀 التشغيل (3 خطوات)

```bash
unzip masarx-customer-frontend-port8083-golden-ready.zip
cd frontend
npm install
npm run build && npm start   # → http://localhost:3000
```

## ✅ تم التحقق فعليًا عبر البروكسي مع الباك إند 8083 (طلبات حقيقية)

| المسار | النتيجة |
|---|---|
| `/public/cities` | 51 مدينة عربية ✓ |
| `/public/carriers/active` | ناقلان (OTO، سمسا) ✓ |
| `/public/quote` فارغ | `VALIDATION_ERROR` عربي + `details` ✓ |
| `/shipments` بدون token | `AUTH_UNAUTHORIZED` "يرجى تسجيل الدخول." ✓ |
| `/auth/me` بدون token | `AUTH_UNAUTHORIZED` "يرجى تسجيل الدخول." ✓ |
| `/auth/otp/request` | `{ expiresInSec: 180 }` ✓ |
| صفحة الهبوط `/` | HTTP 200 ✓ |

## 📋 عقد المصادقة المتّبع (من مستند الـ Endpoints)

- **OTP (الأساسي):** `POST /auth/otp/request { phone }` → `202 { expiresInSec: 180 }` ثم `POST /auth/otp/verify { phone, code, accountType? }` → `200 { accessToken, user, isNewUser }` + كوكي `mtj_refresh` (30 يوم). ينشئ User+Store+Wallet+Session تلقائيًا للمستخدم الجديد.
- **كلمة المرور:** `POST /auth/login { phone, password, accountType? }` → `200 { accessToken, refreshToken, expiresAt, user, wallet, completion }`. إذا لم يُعيّن المستخدم كلمة مرور → `401` بـ `details.code: 'OTP_REQUIRED'` (يلتقطه الفرونت).
- **التحديث:** `POST /auth/refresh` (الكوكي يُرسل تلقائيًا، لا Bearer) → `200 { accessToken }` + تدوير الكوكي (reuse detection).
- **`PATCH /auth/me`:** يقبل فقط `name/fullName/email/nationalId(↔nationalIdOrIqama)/iban/bankName/bankAccountHolder/preferredPaymentMode/avatarUrl` — `password` لم يعد مقبولًا (v2.1.1).
- **`PATCH /stores/me`:** يقبل `name/storeName/logoUrl/whatsappNumber/brandingColor/cityId/district/addressText(↔address)/nationalShortCode/vatNumber/crNumber(↔commercialRegister)/isActive`.
- **`POST /auth/change-password`:** `{ newPassword }` إلزامي + `currentPassword` اختياري للحسابات الجديدة (≥8 أحرف، حرف + رقم).

## 🎨 الهوية البصرية
- اللون الأساسي: `#0E7A4F` (emerald مسار إكس) في `globals.css` + شعار `Logo.tsx`.
- اسبلاش وترحيب بتدرّج `#0E7A4F → #0A5A3A`.
- صفحة هبوط بشريط علوي ثابت + Hero بتدرّج أخضر + بطاقات إحصائية.

## ⚠️ ملاحظات
- **OTP عبر واتساب حقيقي**: الباك إند يُرسل OTP فعليًا (6 أرقام، صلاحية 180ث). لتجربة الدخول تحتاج رقم جوال حقيقي يستقبل واتساب.
- **Idempotency-Key**: عمليات الكتابة المالية (شحنة، تأكيد، شحن محفظة، سحب) ترسل ترويسة Idempotency-Key تلقائيًا عبر `apiClient` لمنع التكرار.
- **الأموال بالهللات**: كل المبالغ بالهللات (`amountHal`، `balanceHal`)؛ الفرونت يحوّل للريال بالقسمة على 100.
