# The desktop, with Node and Agent Pip added. Built from the top folder of this repository by docker-compose.yml.
FROM lscr.io/linuxserver/webtop:ubuntu-xfce-7687af21-ls19
COPY --from=node:24.24.0-bookworm-slim /usr/local/bin/node /opt/node/bin/node
COPY package.json /opt/agent-pip/package.json
COPY src /opt/agent-pip/src
COPY public /opt/agent-pip/public
COPY pc/services/agent-pip /custom-services.d/agent-pip
# A copy downloaded on Windows may have lost its line endings and its permission to run.
RUN sed -i 's/\r$//' /custom-services.d/agent-pip && chmod 755 /custom-services.d/agent-pip
