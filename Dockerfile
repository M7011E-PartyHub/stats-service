# Stage 1: Install dependencies (git needed for github: @partyhub/events), build, and prune devDeps
FROM node:22-alpine AS builder
WORKDIR /app
RUN apk add --no-cache git
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY migrations ./migrations
RUN npm run build && npm prune --omit=dev

# Stage 2: Minimal production image containing only runtime deps and compiled output
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/migrations ./migrations

# Run as non-root user for container security best practices
USER node
EXPOSE 3005
CMD ["node", "dist/server.js"]