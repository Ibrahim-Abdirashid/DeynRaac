FROM node:20-bookworm-slim
WORKDIR /service
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY src ./src
RUN mkdir -p /service/sessions
ENV NODE_ENV=production
EXPOSE 3101
CMD ["npm", "start"]
