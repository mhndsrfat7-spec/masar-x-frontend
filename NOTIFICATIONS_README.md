# 🔔 نظام الإشعارات — Masar X (Web Push + In-App)

## ✅ تم تنفيذه بالكامل

### الملفات الجديدة/المعدّلة

| الملف | الدور |
|---|---|
| `src/lib/push.ts` 🆕 | منطق Web Push الكامل: VAPID، اشتراك، إلغاء، طلب إذن |
| `src/components/common/NotificationsDropdown.tsx` 🆕 | الجرس + Badge + قائمة منسدلة + تعليم كمقروء + زر تفعيل |
| `src/lib/api/services.ts` ✏️ | خدمات `vapidPublicKey` / `pushSubscribe` / `pushUnsubscribe` / `pushStatus` / `markAllRead` / `listWithCount` |
| `src/lib/api/endpoints.ts` ✏️ | نقاط نهاية push (vapid-public-key، push-subscribe، push-unsubscribe، push-status) |
| `src/types/api.ts` ✏️ | أنواع `NotificationsListResponse` / `VapidPublicKeyResponse` / `PushStatusResponse` / `PushSubscribeResponse` / `PushUnsubscribeResponse` |
| `src/hooks/useAuth.ts` ✏️ | طلب الإذن + الاشتراك تلقائيًا بعد الدخول (fire-and-forget، 1.5ث تأخير) |
| `src/components/layout/Sidebar.tsx` ✏️ | استبدال زر الجرس البسيط بمكون `NotificationsDropdown` الكامل |
| `src/i18n/locales/ar.ts` + `en.ts` ✏️ | ترجمات `notifications.*` (title، empty، markAllRead، enableButton، toast.*) |
| `public/sw.js` ✅ موجود | معالجات `push` + `notificationclick` كاملة (focus/openWindow، RTL، badge) |
| `public/manifest.webmanifest` ✅ موجود | PWA manifest مع أيقونات 192/512 |

## 🎯 التدفق الكامل

### 1. طلب الإذن (بعد الدخول تلقائيًا)
```
استخدم أداة البحث على مستوى الموقع (Ctrl+F) للبحث في جميع الملفات.

اضغط على Enter للبحث في كل الملفات، أو على Shift+Enter للبحث في الملف الحالي فقط.

اضغط على ↓ أو ↑ للتنقل بين نتائج البحث.
```
بعد `acceptSession` في `useAuth`:
```typescript
setTimeout(() => {
  enablePushAfterLogin(accessTokenValue).catch(() => {});
}, 1500);
```
`enablePushAfterLogin`:
1. يتحقق من دعم المتصفح (`serviceWorker` + `PushManager` + `Notification`).
2. يطلب `Notification.requestPermission()`.
3. إذا مُنح → `subscribeToPush()`.

### 2. الاشتراك في Web Push (`subscribeToPush`)
```typescript
// 1. جلب VAPID public key
const { publicKey } = await notificationsApi.vapidPublicKey(token);

// 2. تحويل base64url → Uint8Array (مع padding صحيح)
const key = urlBase64ToUint8Array(publicKey);

// 3. الاشتراك (أو إعادة استخدام اشتراك موجود)
const subscription = await registration.pushManager.subscribe({
  userVisibleOnly: true,
  applicationServerKey: key,
});

// 4. إرسال الاشتراك للباك إند
await notificationsApi.pushSubscribe(token, {
  subscription: subscription.toJSON(),  // { endpoint, keys: { p256dh, auth } }
  platform: detectPlatform(),  // WEB_PWA | ANDROID_STORE | IOS_STORE | DESKTOP
});
```

### 3. عرض القائمة (`NotificationsDropdown`)
- **جرس** في الشريط العلوي مع **Badge أحمر** (عدد غير المقروء، ينهار لـ "9+").
- **نقطة نبض** (animate-ping) لجذب الانتباه عند وجود غير مقروء.
- عند الضغط → **قائمة منسدلة** (popover) تعرض آخر 10 إشعارات.
- كل إشعار: عنوان عربي + نص + وقت نسبي (`timeAgo`) + نقطة خضراء إن غير مقروء.
- **تحديث تلقائي كل 30 ثانية** + عند تركيز التبويب (`visibilitychange` / `focus`).
- **زر "تعليم الكل كمقروء"** → `POST /notifications/read { all: true }` (تحديث متفائل فوري).
- الضغط على إشعار → تعليمه مقروء + التنقل لرابطه (`shipment-details` / `wallet` / `invoices`...).
- **زر "تفعيل الإشعارات"** يظهر فقط عندما الإذن غير ممنوح.
- **حالة فارغة** برسالة ودودة.

### 4. استقبال Push Events (`public/sw.js`)
```javascript
self.addEventListener("push", (event) => {
  const payload = parsePushPayload(event);  // JSON أو نص خام
  const title = payload.title || "مسار إكس | Masar X";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      dir: "rtl", lang: "ar",
      tag: payload.tag || "masar-x-notification",
      data: { url: actionUrl },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openOrFocusClient(event.notification.data.url || "/"));
});
```
`openOrFocusClient`: يركّز تبويبًا موجودًا على التطبيق وينقله للرابط، أو يفتح تبويبًا جديدًا — لا يكرر التبويبات.

### 5. معالجة الأخطاء (لا انهيار أبدًا)
| الحالة | الاستجابة |
|---|---|
| رفض المستخدم الإذن | toast: «تم رفض الإذن. يمكنك تفعيلها من إعدادات المتصفح.» |
| فشل الاشتراك | toast: «تعذّر تفعيل الإشعارات. حاول مرة أخرى لاحقًا.» |
| متصفح غير مدعوم | toast: «متصفحك لا يدعم الإشعارات الفورية.» |
| وضع demo | toast info: «الإشعارات الفورية غير متاحة في الوضع التجريبي.» |
| فشل تعليم الكل | toast خطأ + إعادة تحميل الحالة الحقيقية من الخادم |
| فشل جلب الإشعارات | يبقى الواجهة تعمل (قائمة فارغة) |

كل الدوال في `lib/push.ts` **لا ترمي استثناءات** — تُرجع `{ ok: false, reason }` منمّطًا.

## 📱 الاستجابة (Responsive)

| الجهاز | السلوك |
|---|---|
| **هاتف** (<sm) | خلفية معتمة (backdrop) تغلق القائمة عند اللمس + عرض `calc(100vw-1rem)` |
| **تابلت** (sm) | قائمة بعرض 320px (`w-80`) مثبّتة جانبيًا |
| **ابتوب** (lg+) | قائمة 320px مثبّتة يمين/يسار حسب اتجاه اللغة |

الجرس نفسه: `h-8 w-8` على الهاتف، `h-9 w-9` على الابتوب — مطابق للأزرار الأخرى في الشريط العلوي.

## 🌐 دعم RTL/LTR
- القائمة تنفتح من الجانب الصحيح (`left-0` في RTL، `right-0` في LTR).
- الإشعارات تُعرض بالعربية أولًا (`titleAr` قبل `title`).
- إشعارات الـ Push من الـ SW بـ `dir: "rtl", lang: "ar"`.

## ✅ تم التحقق فعليًا عبر البروكسي مع الباك إند 8083

| المسار | النتيجة |
|---|---|
| `GET /notifications` (بدون token) | `AUTH_UNAUTHORIZED` "يرجى تسجيل الدخول." ✓ |
| `GET /notifications/vapid-public-key` (بدون token) | `AUTH_UNAUTHORIZED` ✓ (المسار موجود) |
| `GET /notifications/push-status` (بدون token) | `AUTH_UNAUTHORIZED` ✓ (المسار موجود) |
| `POST /notifications/push-subscribe` (بدون token) | `AUTH_UNAUTHORIZED` ✓ |
| `POST /notifications/read {all:true}` (بدون token) | `AUTH_UNAUTHORIZED` ✓ |
| `GET /sw.js` | HTTP 200, `application/javascript`, 5027 بايت ✓ |
| `GET /manifest.webmanifest` | HTTP 200 ✓ |
| `GET /icons/icon-192.png` | HTTP 200 ✓ |
| `POST /auth/otp/request` | `{ expiresInSec: 180 }` ✓ |

## 🚀 التشغيل
```bash
unzip masarx-customer-frontend-port8083-notifications-ready.zip
cd frontend
npm install
npm run build && npm start   # → http://localhost:3000
```

## ⚠️ ملاحظات مهمة

1. **الإذن يُطلب مرة واحدة**: بعد منحه، المتصفح يتذكره. زر "تفعيل الإشعارات" يختفي تلقائيًا.
2. **إذا رفض المستخدم**: المتصفح لن يعرض النافذة مجددًا — يجب على المستخدم تغيير الإذن من إعدادات الموقع.
3. **OTP عبر واتساب حقيقي**: لاختبار التدفق الكامل، تحتاج رقم جوال يستقبل واتساب لإدخال رمز OTP الـ6 أرقام.
4. **Service Worker في الإنتاج فقط**: `ServiceWorkerRegistration.tsx` يسجّل `/sw.js` فقط في `NODE_ENV=production`.
5. **الـ VAPID key**: يُجلب ديناميكيًا من `/notifications/vapid-public-key` — لا حاجة لترميزه في الفرونت.
6. **`pushSentCount`**: يُحتسب على الباك إند عند إرسال push فعلي. لاختباره، اشترك بنجاح (بعد منح الإذن) ثم اطلب من الباك إند إرسال إشعار تجريبي — سيصل عبر الـ SW كإشعار نظام.
