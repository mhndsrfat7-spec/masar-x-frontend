# تغييرات بيئة الباك إند — ماذا يتغير بالضبط

## الملف: `/root/msarx/.env` (3 أسطر فقط — يعملها deploy.sh تلقائياً)

| المتغير | القيمة القديمة (عندك الآن) | القيمة الجديدة | لماذا |
|---|---|---|---|
| `PUBLIC_BASE_URL` | `https://masarx.com` | `https://api.msarex.com` | تقرأه `payment-intent.service.ts` لتوليد **رابط عودة 3DS** — بدونه يرتد المستخدم من صفحة البنك لعنوان مكسور |
| `MOYASAR_CALLBACK_URL` | `https://api.masarx.com/api/v1/webhooks/moyasar` | `https://api.msarex.com/api/v1/webhooks/moyasar` | عنوان الويبهوك المسجّل عند إنشاء الدفع |
| `OTO_WEBHOOK_URL` | `https://api.masarx.com/api/v1/webhooks/carriers/OTO` | `https://api.msarex.com/api/v1/webhooks/carriers/OTO` | ويبهوك شركة OTO لأحداث الشحن |

> لاحظ أن القيم القديمة عندك تشير لنطاق `masarx.com` — وهو ليس النطاق
> الذي اشتريته (msarex.com). هذا الخطأ كان سيكسر الدفع بصمت، وdeploy.sh
> يصلحه تلقائياً (مع نسخة احتياطية `.bak.التاريخ` قبل أي تعديل).

## ما لا يتغير إطلاقاً

- `MOYASAR_SECRET_KEY` (sk_test) — يبقى كما هو في سيرفرك
- كل أسرار JWT وSTAFF — كما هي
- `DATABASE_URL` و`REDIS_URL` — تشير لحاويات postgres/redis الداخلية
- إعدادات الناقلين (SMSA/Aramex/SPL/OTO) — كما هي
- `DEV_OTP_ENABLED` — يبقى true أثناء الاختبار (**اجعله false عند الإطلاق**)

## بعد التعديل — إلزامي

المتغيرات تُقرأ عند **إنشاء الحاوية**:
```bash
cd /root/msarx
docker compose -f docker-compose.prod.yml -f docker-compose.msarex-edge.yml up -d app
```
(deploy.sh ينفذها تلقائياً في خطوته العاشرة)

## CORS — لا حاجة

نداءات الفرونت تمر عبر بروكسي Vercel (خادم←خادم) فلا تخضع لـCORS،
ولا يوجد أي إعداد CORS مطلوب في الباك إند.
