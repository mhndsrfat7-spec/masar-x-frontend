# ════════════════════════════════════════════════════════════════
# Masar X Customer Frontend — Production Dockerfile (Node.js 20 Alpine)
# Multi-stage: deps → builder → runner (standalone output)
# ════════════════════════════════════════════════════════════════

# ─── Stage 1: deps ───
FROM oven/bun:1.4.0-alpine AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# ─── Stage 2: builder ───
FROM node:20-alpine AS builder
WORKDIR /app
# NEXT_PUBLIC_* vars are INLINED into the client bundle at build time.
#   - API_MODE: "real" (production) / "demo" (mock data)
#   - MOYASAR_PUBLISHABLE_KEY: pk_test_... for sandbox, pk_live_... for live.
# Pass at build: --build-arg NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY=pk_live_xxx
ARG NEXT_PUBLIC_API_MODE=real
ENV NEXT_PUBLIC_API_MODE=${NEXT_PUBLIC_API_MODE}
ARG NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY=${NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY}
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
RUN apk add --no-cache libc6-compat
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ─── Stage 3: runner ───
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_PUBLIC_API_MODE=real
# Set BACKEND_URL to the HTTPS API origin at deployment time.
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV TZ=Asia/Riyadh

RUN apk add --no-cache libc6-compat tzdata wget

RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone/.next ./.next
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone/public ./public

USER nextjs
EXPOSE 3000

CMD ["node", "server.js"]
