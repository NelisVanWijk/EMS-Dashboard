FROM node:22-alpine
WORKDIR /app
COPY server.mjs ./
COPY energy.mjs ./
COPY realtime.mjs ./
COPY defaults.json ./
COPY public ./public
ENV HOST=0.0.0.0 PORT=8099 DATA_DIR=/data
EXPOSE 8099
CMD ["node", "server.mjs"]
