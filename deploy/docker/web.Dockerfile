# Portal (Next.js) image for the office server. Build context: repository root.
# Full bookworm image: includes the OpenSSL libraries Prisma needs, no apt step.
FROM node:20-bookworm AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 BUILD_STANDALONE=1
RUN npm run build

# One-off jobs (docker compose run --rm migrate | seed | create-admin): the full
# source tree, so the seed and the admin script can run with tsx.
FROM build AS tools
CMD ["npx", "prisma", "migrate", "deploy"]

FROM node:20-bookworm AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
# Secrets arrive as files (Docker secrets), never as image layers or .env files.
CMD ["sh", "-c", "export DATABASE_URL=\"$(cat /run/secrets/database_url)\" AUTH_ENCRYPTION_KEY=\"$(cat /run/secrets/auth_encryption_key)\"; exec node server.js"]
