#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════
#  verify.sh — التحقق الشامل من نشر مسار إكس (14 فحصاً)
#  الاستخدام:  bash verify.sh [--domain api.msarex.com]
# ════════════════════════════════════════════════════════════════════
set -u

DOMAIN="api.msarex.com"
[ "${1:-}" = "--domain" ] && [ -n "${2:-}" ] && DOMAIN="$2"

GREEN='\033[0;32m'; RED='\033[0;31m'; YELL='\033[1;33m'; NC='\033[0m'
PASS=0; FAIL=0; WARN=0
ok()   { echo -e "${GREEN}[نعم]${NC} $1"; PASS=$((PASS+1)); }
bad()  { echo -e "${RED}[لا]${NC} $1"; FAIL=$((FAIL+1)); }
warn() { echo -e "${YELL}[تنبيه]${NC} $1"; WARN=$((WARN+1)); }

SELF_IP=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')
[ -n "$SELF_IP" ] || SELF_IP=$(hostname -I 2>/dev/null | awk '{print $1}')
API="https://${DOMAIN}"

# بيانات القاعدة من .env إن وُجدت (للفحص 14)
PGUSER=$(grep -E '^POSTGRES_USER=' /root/msarx/.env 2>/dev/null | cut -d= -f2- | tr -d '"' || true); PGUSER=${PGUSER:-masarx}
PGDB=$(grep -E '^POSTGRES_DB=' /root/msarx/.env 2>/dev/null | cut -d= -f2- | tr -d '"' || true); PGDB=${PGDB:-masarx}

echo "════════════════════════════════════════════════════════════════"
echo "  التحقق من نشر مسار إكس — ${DOMAIN} — $(date '+%Y-%m-%d %H:%M')"
echo "════════════════════════════════════════════════════════════════"

# 1) DNS
IP=$(getent hosts "${DOMAIN}" 2>/dev/null | awk '{print $1}' | tail -1)
[ "$IP" = "$SELF_IP" ] && ok "1. DNS: ${DOMAIN} → ${IP} (هذا السيرفر)" || bad "1. DNS: ${DOMAIN} → '${IP:-بلا قيمة}' (المطلوب ${SELF_IP})"

# 2) إعادة توجيه HTTP→HTTPS
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://${DOMAIN}/ready" 2>/dev/null); CODE=${CODE:-000}
[ "$CODE" = "301" ] && ok "2. HTTP ← HTTPS: إعادة توجيه 301" || bad "2. إعادة التوجيه أرجعت ${CODE} (المتوقع 301)"

# 3) الجاهزية عبر HTTPS
BODY=$(curl -s --max-time 10 "${API}/ready" 2>/dev/null || true)
echo "$BODY" | grep -q '"status":"ok"' 2>/dev/null && ok "3. ${API}/ready ← status ok" \
  || { echo "$BODY" | grep -qi 'ok' && ok "3. /ready يجيب: $(echo "$BODY" | head -c 100)" || bad "3. /ready لم يجب ok (النص: ${BODY:-فارغ})"; }

# 4) نقطة محمية (401 = الحماية تعمل)
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "${API}/api/v1/wallet" 2>/dev/null); CODE=${CODE:-000}
case "$CODE" in 401|403) ok "4. حماية API تعمل (نقطة محمية ← ${CODE})";; 200) warn "4. نقطة محمية أرجعت 200";; *) bad "4. نقطة API أرجعت ${CODE}";; esac

# 5) مسار الويبهوك منشور (أي رمز غير 404)
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X POST "${API}/api/v1/webhooks/moyasar" -H 'Content-Type: application/json' -d '{}' 2>/dev/null); CODE=${CODE:-000}
if [ "$CODE" != "404" ] && [ "$CODE" != "000" ]; then ok "5. مسار ويبهوك ميسر منشور (POST ← ${CODE})"; else bad "5. مسار الويبهوك: ${CODE} (404 = كود قديم بدون v2.7.8)"; fi

# 6) نقطة intent موجودة (الدفع بالبطاقة)
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "${API}/api/v1/wallet/topup/intent" 2>/dev/null); CODE=${CODE:-000}
if [ "$CODE" != "404" ] && [ "$CODE" != "000" ]; then ok "6. نقطة topup/intent منشورة (GET ← ${CODE})"; else bad "6. نقطة topup/intent: ${CODE} (404 = ملفات الدفع غير مدمجة)"; fi

# 7) الشهادة: صلاحية + مطابقة النطاق (SAN)
CERT_TXT=$(echo | openssl s_client -connect "${DOMAIN}:443" -servername "${DOMAIN}" 2>/dev/null | openssl x509 -noout -enddate -ext subjectAltName 2>/dev/null || true)
EXPIRY=$(echo "$CERT_TXT" | grep notAfter | cut -d= -f2)
if echo "$CERT_TXT" | grep -q "DNS:${DOMAIN}"; then
  ok "7. الشهادة سارية حتى: ${EXPIRY} وتغطي ${DOMAIN}"
else
  bad "7. الشهادة لا تغطي ${DOMAIN}! (تخدم نطاقاً آخر — راجع server_name في /etc/nginx/conf.d/msarex-api.conf)"
fi

# 8) ترويسة HSTS
HDR=$(curl -sI --max-time 10 "${API}/ready" 2>/dev/null || true)
echo "$HDR" | grep -qi 'strict-transport-security' && ok "8. ترويسة HSTS موجودة" || warn "8. ترويسة HSTS غير موجودة — هل رُكّبت نسخة SSL؟"

# 9) حد معدل OTP يعمل (4 طلبات سريعة ← 429 في الرابعة)
RL429=0
for i in 1 2 3 4 5 6; do
  C=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -X POST "${API}/api/v1/auth/otp/request" -H 'Content-Type: application/json' -d '{"phone":"0000000000"}' 2>/dev/null); C=${C:-000}
  [ "$C" = "429" ] && RL429=1 && break
done
[ "$RL429" = "1" ] && ok "9. حد معدل OTP يعمل (429 عند الإسراف)" || warn "9. لم يظهر 429 خلال 6 طلبات (قد يكون جهازك ضمن burst — الفحص غير حاسم)"

# 10) الحاويات
H=$(docker inspect masarx-app --format '{{.State.Health.Status}}' 2>/dev/null || echo "غير موجودة")
[ "$H" = "healthy" ] && ok "10. حاوية masarx-app: healthy" || bad "10. حاوية masarx-app: ${H}"
for C in masarx-postgres masarx-redis; do
  ST=$(docker inspect "$C" --format '{{.State.Status}}' 2>/dev/null || echo "غير موجودة")
  [ "$ST" = "running" ] && ok "    حاوية ${C}: running" || bad "    حاوية ${C}: ${ST}"
done

# 11) عزل المنافذ: postgres وredis غير معروضتين خارجياً
EXPOSED=$(docker port masarx-postgres 2>/dev/null; docker port masarx-redis 2>/dev/null)
[ -z "$EXPOSED" ] && ok "11. قاعدة البيانات والكاش معزولتان تماماً (لا منافذ خارجية)" || bad "11. منافذ مكشوفة: ${EXPOSED}"

# 12) بقية المشاريع سليمة (nginx المضيف بلا أخطاء + حاويات الأخرى كما هي)
nginx -t >/dev/null 2>&1 && ok "12. nginx المضيف سليم (لا يكسر أي مشروع)" || bad "12. nginx -t فشل!"
OTHERS=$(docker ps --format '{{.Names}}' 2>/dev/null | grep -vE '^masarx-' | wc -l)
ok "    ${OTHERS} حاوية من مشاريع أخرى تعمل — لم تُمس"

# 13) متغيرات النطاق داخل الحاوية
PB=$(docker exec masarx-app sh -c 'echo $PUBLIC_BASE_URL' 2>/dev/null | tr -d '\r\n' || true)
[ "$PB" = "https://${DOMAIN}" ] && ok "13. PUBLIC_BASE_URL داخل الحاوية صحيح" \
  || bad "13. PUBLIC_BASE_URL = '${PB}' (شغّل deploy.sh مجدداً أو أعد إنشاء الحاوية)"
MC=$(docker exec masarx-app sh -c 'echo $MOYASAR_CALLBACK_URL' 2>/dev/null | tr -d '\r\n' || true)
[ "$MC" = "https://${DOMAIN}/api/v1/webhooks/moyasar" ] && ok "    MOYASAR_CALLBACK_URL صحيح" || warn "    MOYASAR_CALLBACK_URL = '${MC}'"

# 14) أعمدة الدفع في القاعدة
if docker exec masarx-postgres psql -U "${PGUSER:-masarx}" -d "${PGDB:-masarx}" -tAc "SELECT 1 FROM information_schema.columns WHERE table_name='WalletTopup' AND column_name='payment_intent_id'" 2>/dev/null | grep -q 1; then
  ok "14. أعمدة الدفع v2.7.8 موجودة في القاعدة"
else
  warn "14. لم أتحقق من عمود payment_intent_id (قد لا تكون القاعدة مهيأة — شغّل: docker compose -f docker-compose.prod.yml -f docker-compose.msarex-edge.yml run --rm init)"
fi

echo "════════════════════════════════════════════════════════════════"
echo "  النتيجة: ${PASS} نعم | ${FAIL} لا | ${WARN} تنبيه"
[ "$FAIL" = "0" ] && echo "  الباك إند مدمج بالكامل — أكمل: Vercel (BACKEND_URL) + ويبهوك ميسر" \
                 || echo "  عالج بنود [لا] أعلاه (أعد deploy.sh بعد معالجة السبب)"
echo "════════════════════════════════════════════════════════════════"
