FROM node:18-alpine

RUN apk add --no-cache ca-certificates curl wget bash unzip tar

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
EXPOSE 3000
CMD ["node", "app.js"]
