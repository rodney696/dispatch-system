FROM node:24-alpine AS dependencies
WORKDIR /app
COPY package.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm install

FROM dependencies AS build
COPY apps/api apps/api
COPY database database
RUN npm run build --workspace @dispatch/api

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/database ./database
EXPOSE 3000
CMD ["node", "apps/api/dist/server.js"]
