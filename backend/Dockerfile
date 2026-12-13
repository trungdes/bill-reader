# Backend API. Node 24 runs the TypeScript sources directly (type stripping), so there is
# no build step. Dev dependencies stay installed: the Prisma CLI applies migrations on start.
FROM node:24-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# Generate the Prisma Client. The config needs a DATABASE_URL, but generate never connects.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npx prisma generate

ENV PORT=3000 UPLOAD_DIR=/data/uploads
EXPOSE 3000
# Apply pending migrations, then start the server.
CMD ["sh", "-c", "npx prisma migrate deploy && node src/server.ts"]
