FROM node:20-alpine

WORKDIR /app

RUN npm install -g pnpm@9.15.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json ./apps/web/
COPY apps/api/package.json ./apps/api/
COPY packages ./packages
COPY prisma ./prisma

RUN pnpm install --frozen-lockfile

COPY . .

RUN pnpm --filter @studyhouse/web build

WORKDIR /app/apps/web

EXPOSE 3000

CMD ["pnpm", "start"]
