# متطلبات الباك اند — الدفع المضمن داخل المشروع (Moyasar Inline)

**التاريخ:** 22 نوفمبر 2026
**المرحلة:** PHASE 06 — Moyasar In-App Payment
**الحالة:** الفرونت جاهز، الباك اند يحتاج تعديلاً واحداً

---

## ما تم إنجازه في الفرونت (✅ منتهٍ)

1. أُنشئ مكوّن `src/components/common/MoyasarCheckout.tsx` — يحمّل SDK مويسر الرسمي (`https://cdn.moyasar.com/moyasar.js`) ويرسم النموذج المضمن `Moyasar.init({ element, amount(halalas), currency, description, publishable_api_key, methods:[creditcard,applepay,stcpay], callback_url, on_completed })` **داخل صفحة المشروع** (لا تحويل خارجي).
2. بيانات البطاقة تذهب من المتصفح إلى مويسر مباشرة عبر قناة SDK المؤمّنة — **لا تمرّ بكود الفرونت ولا بالباك اند** (متوافق مع PCI ومتطلب «استخدم عناصر الدفع الرسمية المعتمدة»).
3. دُمج النموذج في `WalletPage` كخطوة دفع داخل ديالوج شحن المحفظة، مع إزالة التحويل الخارجي القديم `window.location.href = res.paymentUrl` (الذي كان مكسوراً أصلاً).
4. أُضيفت `walletApi.confirmTopupMoyasar` في طبقة الخدمات لإرسال نتيجة الدفع للباك اند للتأكيد.
5. المفتاح العام `NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY` (pk_test_...) في env الفرونت (آمن). **المفتاح السري sk_ يبقى في الباك اند فقط**.
6. فحص الأنواع والبناء نجحا (`tsc --noEmit` EXIT=0، `next build` EXIT=0).

## المشكلة المكتشفة في الباك اند (🔴 BLOCKER)

الـ endpoint الحالي `POST /wallet/topup` بمسار `method:"MOYASAR_CARD"` **يفرض بيانات بطاقة خام** ويرفض كل البدائل الآمنة:

| الطلب المُختبَر | الاستجابة |
| :--- | :--- |
| `{method:"MOYASAR_CARD", source:{type:"token", token:"..."}}` | ❌ HTTP 500 — `source.number/month/year is missing` (يتجاهل الـ token) |
| `{method:"MOYASAR_CARD", moyasarPaymentId:"..."}` | ❌ HTTP 500 — نفس الخطأ (يتجاهل معرّف الدفع) |
| `{method:"MOYASAR_CARD"}` بدون source | ❌ HTTP 500 — يطلب بيانات البطاقة الخام |

**النتيجة:** مسار الدفع المضمن الآمن (الذي ينشئ الدفع client-side عبر SDK) **لا يمكنه تأكيد الرصيد** لأن الباك اند لا يقبل إلا بيانات البطاقة الخام — وهو ما يخالف قواعد الأمان ولا تدعمه SDK المضمنة.

## الحل المطلوب من مطوّر الباك اند (اختر واحداً)

### الخيار الموصى به (أبسط): تأكيد بمعرّف الدفع
إضافة مسار يقبل معرّف الدفع الذي أنشأته SDK مويسر، ويتحقق منه بالمفتاح السري ثم يُضيف الرصيد:

```
POST /wallet/topup/confirm
Authorization: Bearer <accessToken>
Idempotency-Key: <uuid>
Content-Type: application/json

{
  "moyasarPaymentId": "<payment.id from SDK on_completed>",
  "amount": 10,
  "amountHal": 1000,
  "currency": "SAR"
}
```

المنطق في الباك اند:
1. `GET https://api.moyasar.com/v1/payments/<id>` بالمفتاح السري (Basic Auth).
2. تحقّق: `status === "paid"` و`amount === amountHal` و`currency === "SAR"`.
3. تحقّق من عدم تكرار (idempotency) — لا تُضيف الرصيد مرتين لنفس الدفع.
4. أضِف الرصيد للمحفظة + سجّل حركة `TOPUP` + أنشئ إشعاراً.
5. أعد `{ ok: true, transactionId, status: "COMPLETED", balanceAfterHal }`.

الفرونت جاهز للاتصال بهذا الـ endpoint فور نشره (يستدعي `walletApi.confirmTopupMoyasar`).

### الخيار البديل: Payment Intent
`POST /wallet/topup` ينشئ Payment Intent server-side ويعيد `{ id, amount, currency, clientSecret }`، ويعرض الفرونت النموذج مرتبطاً بذلك الـ intent، ثم webhook مويسر يضيف الرصيد.

### الخيار الثالث: قبول token source
تعديل `POST /wallet/topup` لـ `MOYASAR_CARD` ليقبل `source:{type:"token", token}` (الـ token من SDK) بدل بيانات البطاقة الخام.

## ما يحتاجه الفرونت عند 3D Secure (خطوة لاحقة)
عند بطاقة تتطلب 3DS، تُعيد SDK `status:"initiated"` + `source.transaction_url`، ويُعاد المستخدم بعد التحقق إلى `callback_url?id=<paymentId>`. يحتاج الفرونت لاحتضان معالج في صفحة `/wallet` يلتقط `id` من الـ query ويستدعي `/wallet/topup/confirm`. (البنية التحتية جاهزة في `MoyasarCheckout`؛ يلزم إضافة المعالج عند تفعيل الباك اند.)

## ما لن أفعله
- ❌ لن أجمع بيانات البطاقة الخام في الفرونت (مخالف لقواعدك ولـ PCI).
- ❌ لن أُزيّف نجاح الدفع — الواجهة تعرض حالة صادقة («تم الدفع عبر مويسر، بانتظار تأكيد الباك اند») مع معرّف الدفع للمطابقة اليدوية.
- ❌ لن ألمس المفتاح السري من الفرونت.

## التحقق بعد تطبيق الباك اند
بعد نشر أيٍّ من الخيارات أعلاه، الاختبار:
1. شحن المحفظة بمبلغ صغير في بيئة test.
2. الدفع ببطاقة اختبار مويسر داخل النموذج المضمن.
3. تأكيد ظهور الرصيد من الباك اند (وليس من استجابة المتصفح).
4. اختبار التكرار (نفس الدفع مرتين → رصيد واحد فقط).

---
*هذه الوثيقة تكمّل تقرير التدقيق في `PHASE01_Discovery_Audit_Report.md`.*

---

## ملاحظة تحديث — 26 نوفمبر 2026

هذا الملف يوثق اقتراح الدفع المضمن وملاحظات الاختبار الحية في 22 نوفمبر 2026، وهو سجل تاريخي وليس العقد المعتمد الآن. وصل تقرير Backend أحدث بتاريخ 25 نوفمبر يصف شحنًا ينشأ في الخادم ثم يعيد رابط Hosted Checkout ومعرفًا لمتابعة الحالة. عدل الفرونت ليتبع هذا الوصف؛ لم يثبت التوافق على staging مصادق عليه. راجع `docs/MASARX_API_REPORT_REVIEW_AR.md` للنتائج والفجوات.

لا تستخدم نسخة الاختبار القديمة أو نتيجة callback في المتصفح لإثبات الدفع. يجب أن يتحقق الباك إند من الدفع والمبلغ والعملة عبر Moyasar ويضيف الرصيد بعد تحقق موثوق. توثيق Moyasar يفرق بين `callback_url` لإعادة توجيه العميل وبين Webhooks المضبوطة منفصلًا عبر HTTPS؛ التفاصيل وروابط المصادر في تقرير المراجعة الأحدث.
