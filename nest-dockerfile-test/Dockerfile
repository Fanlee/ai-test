# ---------- 基础阶段：安装 pnpm ----------
FROM node:26-alpine AS base
WORKDIR /app
RUN npm install -g pnpm@12

# ---------- 安装全部依赖（含开发依赖，用于构建） ----------
FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# ---------- 构建阶段：编译 TypeScript ----------
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm build

# ---------- 安装生产依赖 ----------
FROM base AS prod-deps
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile

# ---------- 运行阶段 ----------
FROM node:26-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/public ./public
COPY --chown=node:node package.json ./

# 使用非 root 用户运行
USER node

EXPOSE 3000

CMD ["node", "dist/main.js"]
