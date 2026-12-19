FROM node:22-alpine AS dependencies

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM dependencies AS build
COPY . .
ARG VITE_LEADERBOARD_API
RUN pnpm build

FROM node:24-bookworm-slim AS leaderboard
COPY --from=dependencies /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
WORKDIR /app/leaderboard
RUN corepack enable
COPY leaderboard/package.json leaderboard/pnpm-lock.yaml leaderboard/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY leaderboard ./
COPY scripts/leaderboard-types.mjs /app/scripts/
COPY src/puzzleBook.ts src/puzzles.ts src/randomPuzzle.ts /app/src/
COPY src/game/engine.ts /app/src/game/
COPY src/leaderboard/rules.ts /app/src/leaderboard/
ENV PATH="/app/leaderboard/node_modules/.bin:${PATH}"
# This ID is only used by the local D1 simulator.
ENV GLOW_TRAIL_D1_ID=00000000-0000-4000-8000-000000004187
RUN pnpm typecheck && pnpm test && pnpm build
CMD ["sh", "-ec", "cf d1 migrations apply \"$GLOW_TRAIL_D1_ID\" --local && exec cf dev -- --host 0.0.0.0 --port 8787"]

FROM dependencies AS browser-test
RUN apk add --no-cache chromium font-noto-emoji
ENV CHROMIUM_PATH=/usr/bin/chromium
COPY . .
RUN VITE_BASE_PATH=/Glow-Trail/ pnpm build
CMD ["pnpm", "test"]

FROM nginx:1.27-alpine AS runtime

COPY --from=build /app/dist/client /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
