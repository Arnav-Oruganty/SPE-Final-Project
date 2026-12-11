FROM node:22-alpine AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY app/src ./app/src
COPY app/public ./app/public
COPY app/db ./app/db
RUN mkdir -p /var/log/investment-research && chown node:node /var/log/investment-research
ENV NODE_ENV=production

FROM base AS test
COPY app/tests ./app/tests
CMD ["npm", "test"]

FROM base AS production
USER 1000:1000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:3000/readyz || exit 1
CMD ["node", "app/src/server.js"]
