FROM node:22-alpine AS development

WORKDIR /app

COPY package*.json ./
RUN npm ci

FROM development AS build
# Only public contact fields go into the static bundle.
ARG VITE_LEGAL_NAME
ARG VITE_LEGAL_ADDRESS
ARG VITE_LEGAL_EMAIL
ARG VITE_LEGAL_PHONE
COPY . .
RUN npm run build

# Serve the built assets with nginx
FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
