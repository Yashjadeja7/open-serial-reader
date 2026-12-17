# Serial Reader as a container: the app/ folder and a tiny Node web server that sends the same headers
# as every other host (hosting/headers.json). No packages are installed.
#
#   docker build -t serial-reader .
#   docker run -p 8080:8080 serial-reader
#   docker run -p 8080:8080 -e AUTHOR_APP_URL=https://desk.example.org/ serial-reader
#   docker run -p 8080:8080 -e APP_URL=https://reader.example/ serial-reader   (buying brings readers back here)
#
# Settings come from the same environment variables as every host (tools/write-config.mjs), read when
# the container starts.
FROM node:22-alpine
WORKDIR /srv/reader
COPY --chown=node:node package.json ./
COPY --chown=node:node app ./app
COPY --chown=node:node hosting ./hosting
COPY --chown=node:node tools/write-config.mjs ./tools/
COPY --chown=node:node server/static-server.js ./server/
USER node
ENV PORT=8080 HOST=0.0.0.0
EXPOSE 8080
HEALTHCHECK CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/" || exit 1
CMD ["sh", "-c", "node tools/write-config.mjs && exec node server/static-server.js"]
