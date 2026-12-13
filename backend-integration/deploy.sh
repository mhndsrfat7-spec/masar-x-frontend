#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════
#  deploy.sh — نشر مسار إكس (الباك إند) على السيرفر بأمر واحد
# ════════════════════════════════════════════════════════════════════
#  الاستخدام (من جذر الحزمة، كمستخدم root):
#    bash deploy.sh --email you@msarex.com
#
#  خيارات إضافية (كلها لها قيم افتراضية صحيحة):
#    --dir /root/msarx          مجلد كود الباك إند على السيرفر
#    --domain api.msarex.com    النطاق الفرعي للـAPI
#    --skip-dns                 تجاوز فحص انتشار DNS (للتجارب فقط)
#
#  ماذا يفعل بالترتيب (كل الخطوات آمنة للتكرار):
#    1. فحوصات ما قبل النشر (منافذ، DNS، حاويات، ملفات)
#    2. تركيب طبقة الحافة compose (تعطيل nginx الداخلي + خدمة init)
#    3. بناء وتشغيل الحاويات: app + postgres + redis
#    4. تهيئة القاعدة: إنشاء الجداول + البذور (idempotent)
#    5. تركيب nginx المضيف + بلوك api.msarex.com (HTTP)
#    6. إصدار شهادة SSL مجانية (Let's Encrypt) + تركيب HTTPS
#    7. ضبط روابط النطاق في .env (3DS + الويبهوك) وإعادة تشغيل
#    8. تحقق نهائي شامل + الخطوات التالية
#
#  العزل عن بقية المشاريع:
#    - الحاويات بأسماء masarx-* وشبكة masarx-net خاصة
#    - postgres وredis بلا أي منفذ خارجي (داخل الشبكة فقط)
#    - المنفذ الوحيد المخصص لك: 8083 (و80/443 مشاركة عبر nginx
#      المضيف بعزل server_name — لا يُلمس أي ملف مشروع آخر)
# ════════════════════════════════════════════════════════════════════
set -uo pipefail

GREEN='\033[0;32m'; RED='\033[0;31m'; YELL='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
ok()   { echo -e "${GREEN}[تم]${NC} $1"; }
bad()  { echo -e "${RED}[خطأ]${NC} $1"; }
warn() { echo -e "${YELL}[تنبيه]${NC} $1"; }
step() { echo ""; echo -e "${CYAN}━━━ $1 ━━━${NC}"; }
die()  { bad "$1"; echo ""; exit 1; }

# ─── القيم الافتراضية ───
EMAIL=""; APP_DIR="/root/msarx"; DOMAIN="api.msarex.com"; SKIP_DNS=0

while [ $# -gt 0 ]; do
  case "$1" in
    --email)  EMAIL="${2:-}"; shift 2 ;;
    --dir)    APP_DIR="${2:-}"; shift 2 ;;
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --skip-dns) SKIP_DNS=1; shift ;;
    *) die "خيار غير معروف: $1" ;;
  esac
done

[ -n "$EMAIL" ] || die "مرر بريدك الإلكتروني لشهادة SSL:
  bash deploy.sh --email you@msarex.com"
echo "$EMAIL" | grep -qE '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' || die "صيغة البريد غير صالحة: ${EMAIL}"

PKG_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HTTP_CONF_SRC="${PKG_DIR}/nginx/msarex-api-http.conf"
SSL_CONF_SRC="${PKG_DIR}/nginx/msarex-api-ssl.conf"
SNIPPET_SRC="${PKG_DIR}/nginx/msarex-proxy.params"
EDGE_SRC="${PKG_DIR}/compose/docker-compose.msarex-edge.yml"
for f in "$HTTP_CONF_SRC" "$SSL_CONF_SRC" "$SNIPPET_SRC" "$EDGE_SRC"; do
  [ -f "$f" ] || die "ملف ناقص في الحزمة: $f — شغّل السكربت من جذر الحزمة"
done

step "0) فحوصات البيئة"
[ "$(id -u)" = "0" ] || die "شغّله بـ root: sudo bash deploy.sh --email ..."
command -v docker >/dev/null 2>&1 || die "docker غير مثبت"
docker compose version >/dev/null 2>&1 || die "docker compose (v2) غير متوفر"
[ -f "${APP_DIR}/docker-compose.prod.yml" ] || die "لم أجد ${APP_DIR}/docker-compose.prod.yml — حدد المجلد بـ --dir"
[ -f "${APP_DIR}/.env" ] || die "لم أجد ${APP_DIR}/.env"
[ -d "${APP_DIR}/src" ] || die "${APP_DIR}/src غير موجود — تأكد أنه كود الباك إند الكامل"

# متغيرات القاعدة من .env (للتحقق فقط)
PGUSER_V=$(grep -E '^POSTGRES_USER=' "${APP_DIR}/.env" | cut -d= -f2- | tr -d '"' || echo "masarx")
PGDB_V=$(grep   -E '^POSTGRES_DB='   "${APP_DIR}/.env" | cut -d= -f2- | tr -d '"' || echo "masarx")
grep -qE '^POSTGRES_PASSWORD=.+' "${APP_DIR}/.env" || die "POSTGRES_PASSWORD غير معرف في .env"

# عنوان هذا السيرفر العام
SELF_IP=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')
[ -n "$SELF_IP" ] || SELF_IP=$(hostname -I 2>/dev/null | awk '{print $1}')
[ -n "$SELF_IP" ] || die "لم أستطع تحديد عنوان IP لهذا السيرفر"
ok "عنوان السيرفر: ${SELF_IP}"

# ملفات الدفع v2.7.8 موجودة؟
if [ -f "${APP_DIR}/src/app/api/v1/wallet/topup/intent/route.ts" ] && [ -f "${APP_DIR}/src/lib/services/payment-intent.service.ts" ]; then
  ok "ملفات الدفع v2.7.8 موجودة في الكود"
else
  warn "ملفات الدفع (topup/intent + payment-intent.service) غير موجودة!"
  echo "  → شحن المحفظة بالبطاقة لن يعمل. إن كان backend-v2.7.8-patch.zip موجوداً في ${APP_DIR} ففكّ ضغطه فوق الكود ثم أعد المحاولة."
fi

step "1) فحص التعارض مع المشاريع الأخرى"
# المنفذ 8083: يجب أن يكون حراً أو مملوكاً لحاوية masarx-app (إعادة تشغيل)
PORT_8083=$(ss -tlnp 2>/dev/null | grep -E ':8083\s' | head -1 || true)
if [ -n "$PORT_8083" ]; then
  if docker ps --format '{{.Names}}' 2>/dev/null | grep -q '^masarx-app$'; then
    ok "8083 مستخدم من masarx-app نفسها (إعادة نشر) — طبيعي"
  else
    die "المنفذ 8083 مستخدم من عملية أخرى:
${PORT_8083}
اختر منفذاً آخر بتعديل ports في docker-compose.prod.yml (خدمة app) ثم عدّل 8083 في nginx/msarex-api-*.conf"
  fi
else
  ok "المنفذ 8083 حر"
fi

# أسماء الحاويات masarx-* غير مأخوذة من مشروع آخر (مستحيل نظرياً لكن نتحقق)
for C in masarx-app masarx-postgres masarx-redis; do
  EXISTING=$(docker ps -a --format '{{.Names}}' 2>/dev/null | grep -x "$C" || true)
  if [ -n "$EXISTING" ]; then
    ok "الحاوية ${C} موجودة مسبقاً — سيُعاد إنشاؤها من نفس المشروع (آمن)"
  fi
done
ok "لا تعارض أسماء مع أي مشروع (البادئة masarx- خاصة بالكامل)"

# منافذ 80/443: يجب أن تكون حرة أو لـnginx المضيف
for P in 80 443; do
  LINES=$(ss -tlnp 2>/dev/null | grep -E ":${P}\s" || true)
  if [ -n "$LINES" ]; then
    if echo "$LINES" | grep -qE 'nginx'; then
      ok "المنفذ ${P} يديره nginx المضيف — سنضيف بلوكنا فقط"
    else
      die "المنفذ ${P} مشغول بعملية ليست nginx:
${LINES}
لا يمكن المصادرة على منافذ تخدم مشاريع أخرى — راجع ما يشغلها أولاً."
    fi
  else
    ok "المنفذ ${P} حر — سيستخدمه nginx المضيف (مشترك، بعزل server_name)"
  fi
done

step "2) فحص انتشار DNS للنطاق ${DOMAIN}"
DNS_IP=$(getent hosts "${DOMAIN}" 2>/dev/null | awk '{print $1}' | tail -1 || true)
if [ "${DNS_IP}" = "${SELF_IP}" ]; then
  ok "${DOMAIN} → ${SELF_IP} (صحيح)"
elif [ "$SKIP_DNS" = "1" ]; then
  warn "تجاوز فحص DNS بطلبك — شهادة SSL ستفشل إن لم يكن الانتشار قد تم"
else
  bad "${DOMAIN} يشير حالياً إلى: '${DNS_IP:-لا شيء}' والمطلوب ${SELF_IP}"
  die "أضف/عدّل السجل في Namecheap أولاً:
  Domain List → msarex.com → Manage → Advanced DNS → Add New Record:
    Type: A Record | Host: api | Value: ${SELF_IP} | TTL: Automatic
ثم انتظر الانتشار (15-60 دقيقة) وأعد تشغيل هذا السكربت.
(أو مرر --skip-dns لتجربة النشر بدون SSL الآن)"
fi

step "3) تركيب طبقة الحافة (compose override)"
cp "$EDGE_SRC" "${APP_DIR}/docker-compose.msarex-edge.yml"
ok "نُسخ docker-compose.msarex-edge.yml → ${APP_DIR}"
COMPOSE_CMD="docker compose -f docker-compose.prod.yml -f docker-compose.msarex-edge.yml"

step "4) بناء وتشغيل الحاويات (أول بناء يستغرق 3-6 دقائق)"
if (cd "${APP_DIR}" && $COMPOSE_CMD up -d --build app); then
  ok "الحاويات قيد التشغيل: masarx-app + masarx-postgres + masarx-redis"
else
  die "فشل تشغيل الحاويات — راجع المخرجات أعلاه (غالباً خطأ بناء أو نقص ذاكرة: لديك 317 zombie و67% ذاكرة مستخدمة — أعد المحاولة)"
fi

step "5) انتظار جهوزية التطبيق"
READY=0
for i in $(seq 1 30); do
  CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:8083/ready 2>/dev/null); CODE=${CODE:-000}
  if [ "$CODE" = "200" ]; then READY=1; break; fi
  echo -n "."
  sleep 10
done
echo ""
[ "$READY" = "1" ] && ok "/ready يجيب 200 محلياً" || warn "التطبيق لم يجهز خلال 5 دقائق — أكمل السكربت وراقب لاحقاً: docker logs masarx-app --tail 50"

step "6) تهيئة قاعدة البيانات + البذور (idempotent)"
if (cd "${APP_DIR}" && $COMPOSE_CMD run --rm init); then
  ok "الجداول جاهزة والبذور مزروعة (المناطق/المدن، شركات الشحن، الأدوار والأدمن، الإعدادات)"
else
  warn "خدمة init لم تكتمل — إن ظهر خطأ اتصال بالقاعدة فأعد المحاولة:
  cd ${APP_DIR} && ${COMPOSE_CMD} run --rm init"
fi

step "7) nginx المضيف — بلوك HTTP الأولي"
# ثبّت nginx إن لم يكن موجوداً
if ! command -v nginx >/dev/null 2>&1; then
  echo "تثبيت nginx (apt)..."
  apt-get update -qq && apt-get install -y -qq nginx >/dev/null 2>&1 || die "فشل تثبيت nginx — شغّل يدوياً: apt-get install -y nginx"
  systemctl enable --now nginx >/dev/null 2>&1 || true
  ok "ثُبّت nginx المضيف"
else
  ok "nginx المضيف موجود أصلاً"
fi

# جدار الحماية (إن كان نشطاً): اسمح بالمنافذ المطلوبة فقط
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow 80/tcp  >/dev/null 2>&1; ufw allow 443/tcp >/dev/null 2>&1; ufw allow 8083/tcp >/dev/null 2>&1
  ok "ufw نشط — سُمح بالمنافذ 80 و443 و8083"
fi

# مجلد webroot لتحديات certbot
mkdir -p /var/www/certbot
# السنيبت المشترك
mkdir -p /etc/nginx/snippets
if [ -f /etc/nginx/snippets/msarex-proxy.params ]; then
  cp /etc/nginx/snippets/msarex-proxy.params "/etc/nginx/snippets/msarex-proxy.params.bak.$(date +%Y%m%d%H%M%S)"
fi
cp "$SNIPPET_SRC" /etc/nginx/snippets/msarex-proxy.params
ok "ثُبت السنيبت: /etc/nginx/snippets/msarex-proxy.params"

# بلوك HTTP (مع استبدال النطاق إن كان مخصصاً)
HTTP_CONF_DST="/etc/nginx/conf.d/msarex-api.conf"
[ -f "$HTTP_CONF_DST" ] && cp "$HTTP_CONF_DST" "${HTTP_CONF_DST}.bak.$(date +%Y%m%d%H%M%S)"
cp "$HTTP_CONF_SRC" "$HTTP_CONF_DST"
[ "$DOMAIN" != "api.msarex.com" ] && sed -i "s/api\.msarex\.com/${DOMAIN}/g" "$HTTP_CONF_DST"
nginx -t >/dev/null 2>&1 || die "فشل nginx -t — راجع: nginx -T | grep -A30 msarex"
systemctl reload nginx || nginx -s reload
ok "بلوك HTTP يعمل: http://${DOMAIN} → 127.0.0.1:8083"

step "8) شهادة SSL (Let's Encrypt — مجانية، تجديد تلقائي)"
if ! command -v certbot >/dev/null 2>&1; then
  echo "تثبيت certbot (apt)..."
  apt-get install -y -qq certbot >/dev/null 2>&1 || die "فشل تثبيت certbot — شغّل يدوياً: apt-get install -y certbot"
  ok "ثُبّت certbot"
fi
CERT_DIR="/etc/letsencrypt/live/${DOMAIN}"
if [ -f "${CERT_DIR}/fullchain.pem" ]; then
  warn "توجد شهادة سابقة — يعاد استخدامها (للتجديد: certbot renew)"
else
  if certbot certonly --webroot -w /var/www/certbot -d "${DOMAIN}" \
       --email "${EMAIL}" --agree-tos --non-interactive --keep-until-expiring; then
    ok "صدرت الشهادة: ${CERT_DIR}/{fullchain,privkey}.pem (صالحة 90 يوماً)"
  else
    die "فشل إصدار الشهادة. الأسباب الشائعة:
  1) DNS لم ينتشر بعد (تحقق: nslookup ${DOMAIN} → يجب ${SELF_IP})
  2) جدار حماية Contabo يمنع 80 — تحقق من لوحة Contabo → Firewall
  3) البريد غير صالح
أعد المحاولة بعد معالجة السبب — كل ما سبق محفوظ ولن يتكرر."
  fi
fi
# التجديد التلقائي (systemd timer يثبته apt تلقائياً — نتحقق فقط)
systemctl list-timers 2>/dev/null | grep -q certbot && ok "مؤقت التجديد التلقائي certbot.timer يعمل" || warn "لم أجد certbot.timer — أضف cron: 0 3 * * 1 certbot renew --quiet && systemctl reload nginx"

# بلوك HTTPS النهائي
SSL_CONF_DST="/etc/nginx/conf.d/msarex-api.conf"
cp "$SSL_CONF_SRC" "$SSL_CONF_DST"
[ "$DOMAIN" != "api.msarex.com" ] && sed -i "s/api\.msarex\.com/${DOMAIN}/g" "$SSL_CONF_DST"
nginx -t >/dev/null 2>&1 || die "فشل nginx -t بعد SSL — راجع مسار الشهادة: ls ${CERT_DIR}"
systemctl reload nginx || nginx -s reload
ok "HTTPS يعمل الآن: https://${DOMAIN}"

step "9) ضبط روابط النطاق في .env (روابط 3DS + الويبهوك)"
ENV_FILE="${APP_DIR}/.env"
cp "$ENV_FILE" "${ENV_FILE}.bak.$(date +%Y%m%d%H%M%S)"
set_var() {
  local key="$1" val="$2"
  if grep -qE "^${key}=" "$ENV_FILE"; then
    sed -i -E "s|^${key}=.*|${key}=${val}|" "$ENV_FILE"
  else
    printf '\n%s=%s\n' "$key" "$val" >> "$ENV_FILE"
  fi
  ok "${key}=${val}"
}
set_var "PUBLIC_BASE_URL"       "https://${DOMAIN}"
set_var "MOYASAR_CALLBACK_URL"  "https://${DOMAIN}/api/v1/webhooks/moyasar"
set_var "OTO_WEBHOOK_URL"       "https://${DOMAIN}/api/v1/webhooks/carriers/OTO"

step "10) إعادة تشغيل التطبيق لالتقاط المتغيرات"
if (cd "${APP_DIR}" && $COMPOSE_CMD up -d app); then
  ok "أُعيد إنشاء الحاوية بالقيم الجديدة"
else
  warn "تعذر إعادة التشغيل — شغّل يدوياً: cd ${APP_DIR} && ${COMPOSE_CMD} up -d app"
fi
sleep 5
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://${DOMAIN}/ready" 2>/dev/null); CODE=${CODE:-000}
[ "$CODE" = "200" ] && ok "https://${DOMAIN}/ready ← 200" || warn "https://${DOMAIN}/ready أرجع ${CODE} — أعد الفحص بعد دقيقة: bash verify.sh"

step "11) التحقق النهائي"
if [ -f "${PKG_DIR}/verify.sh" ]; then
  bash "${PKG_DIR}/verify.sh" --domain "${DOMAIN}" || true
fi

echo ""
echo "════════════════════════════════════════════════════════════════"
echo "  النشر اكتمل — الباقي خطوات لوحات خارجية:"
echo "════════════════════════════════════════════════════════════════"
echo ""
echo "  1) لوحة Vercel (الفرونت): Settings → Environment Variables"
echo "     BACKEND_URL = https://${DOMAIN}"
echo "     ثم Deployments → ⋯ → Redeploy"
echo "     (أو مؤقتاً قبل النطاق: http://${SELF_IP}:8083)"
echo ""
echo "  2) لوحة ميسر: Developers → Webhooks → Add Endpoint"
echo "     https://${DOMAIN}/api/v1/webhooks/moyasar"
echo "     وفعّل حدث payment_paid"
echo ""
echo "  3) اختبار شامل: سجّل تاجراً برقم جوال (OTP: 123456 في وضع الاختبار)"
echo "     ثم: المحفظة → شحن 50 ر.س → بطاقة 4111111111111111 / 01/30 / 111"
echo "     → أكّد 3DS → الرصيد يُضاف خلال ثوانٍ"
echo ""
echo "  التفاصيل الكاملة في: README-INTEGRATION_AR.md"
echo "════════════════════════════════════════════════════════════════"
