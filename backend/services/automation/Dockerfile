FROM node:22-bookworm-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY ./services/automation/package*.json ./services/automation/
RUN cd services/automation && npm ci --omit=dev

COPY services/automation ./services/automation
COPY shared ./shared

WORKDIR /app/services/automation

EXPOSE 8005

CMD ["npm", "start"]
