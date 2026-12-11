FROM node:22-alpine
RUN apk add --no-cache ffmpeg
WORKDIR /app
COPY backend/package*.json ./backend/
RUN cd backend && npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY backend ./backend
COPY apps/web ./apps/web
COPY deploy/start.sh ./start.sh
RUN chmod -R a+rX /app/backend /app/apps/web && chmod 0555 ./start.sh && mkdir -p /var/cache/seven-tv/artwork /var/cache/seven-tv/hls && chown node:node /var/cache/seven-tv/artwork /var/cache/seven-tv/hls
USER node
ENV PORT=8080 SEVEN_TV_BIND_HOST=0.0.0.0
EXPOSE 8080
ENTRYPOINT ["./start.sh"]
