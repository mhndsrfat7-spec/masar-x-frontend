#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════
#  rollback.sh — التراجع الكامل عن نشر مسار إكس (دون مساس بغيره)
#  الاستخدام:  bash rollback.sh [--dir /root/msarx] [--purge]
#    --purge : يحذف أيضاً مجلدات البيانات (قاعدة البيانات!) والشهادة
# ════════════════════════════════════════════════════════════════════
set -uo pipefail

GREEN='\033[0;32m'; RED='\033[0;31m'; YELL='\033[1;33m'; NC='\033[0m'
ok()   { echo -e "${GREEN}[تم]${NC} $1"; }
warn() { echo -e "${YELL}[تنبيه]${NC} $1"; }
die()  { echo -e "${RED}[خطأ]${NC} $1"; exit 1; }

APP_DIR="/root/msarx"; PURGE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dir)   APP_DIR="${2:-}"; shift 2 ;;
    --purge) PURGE=1; shift ;;
    *) die "خيار غير معروف: $1" ;;
  esac
done

echo "════ التراجع عن نشر مسار إكس ════"
echo "المجلد: ${APP_DIR}"
[ "$PURGE" = "1" ] && echo "وضع --purge: ستحذف بيانات قاعدة البيانات والشهادة نهائياً!"
echo ""
read -r -p "متأكد؟ اكتب نعم للمتابعة: " CONFIRM
[ "$CONFIRM" = "نعم" ] || die "أُلغي التراجع"

# 1) إيقاف الحاويات (بدون حذف البيانات افتراضياً)
if [ -f "${APP_DIR}/docker-compose.prod.yml" ]; then
  (cd "${APP_DIR}" && docker compose -f docker-compose.prod.yml -f docker-compose.msarex-edge.yml down 2>/dev/null) \
    || (cd "${APP_DIR}" && docker compose -f docker-compose.prod.yml down)
  ok "أُوقفت حاويات مسار إكس (البيانات محفوظة في volumes)"
else
  warn "لم أجد ${APP_DIR}/docker-compose.prod.yml — أوقف الحاويات يدوياً: docker rm -f masarx-app masarx-postgres masarx-redis"
fi

# 2) إزالة بلوك nginx (بقية المشاريع لا تتأثر)
for F in /etc/nginx/conf.d/msarex-api.conf /etc/nginx/snippets/msarex-proxy.params; do
  if [ -f "$F" ]; then
    rm -f "$F"
    ok "حُذف ${F}"
  fi
done
if command -v nginx >/dev/null 2>&1; then
  nginx -t >/dev/null 2>&1 && (systemctl reload nginx || nginx -s reload) && ok "أُعيد تحميل nginx (بقية المواقع تعمل كما كانت)"
fi

# 3) الحذف الشامل (اختياري)
if [ "$PURGE" = "1" ]; then
  docker volume rm masarx-prod_postgres-data masarx-prod_redis-data 2>/dev/null && ok "حُذفت مجلدات البيانات" || true
  certbot delete --cert-name api.msarex.com --non-interactive 2>/dev/null && ok "حُذفت الشهادة" || true
  rm -f "${APP_DIR}/docker-compose.msarex-edge.yml"
  ok "حُذفت طبقة الحافة"
fi

echo ""
ok "اكتمل التراجع — بقية مشاريعك لم تُمس بأي شكل."
