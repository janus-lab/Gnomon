# Nomie sync relay, home server. Build from the repository root:
#   docker build -t nomie-relay -f relay/node/Dockerfile .
#   docker run -d --restart unless-stopped -p 8787:8787 -v nomie-relay-data:/data nomie-relay
# The web version (optional): npm run build:web, then add  -v "$PWD/dist-web:/web:ro"
FROM node:22-alpine
WORKDIR /app
COPY relay/core ./relay/core
COPY relay/node ./relay/node
RUN mkdir -p /data /web && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
CMD ["node", "relay/node/server.mjs", "--data", "/data", "--web", "/web", "--port", "8787"]
