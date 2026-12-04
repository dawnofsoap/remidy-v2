# Development only. The repo is bind-mounted at /app, so this image holds just the tools.
# Pinned like deploy/Dockerfile, so a new Node release arrives in one Dependabot pull request for both.
FROM node:26-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f
# Keep in step with packageManager in package.json.
RUN npm install --global pnpm@12.18.0
WORKDIR /app
