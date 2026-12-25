# syntax=docker/dockerfile:1
# 하루던전 운영 이미지 (docs/OPERATIONS.md) — 웹 정적 빌드와 API 서버를 한 컨테이너에서 한 주소로 낸다(웹 `/`, API `/api`).
# 잠금 파일이 그대로면 npm ci 층을 다시 쓰므로, 의존성은 잠금 파일이 바뀔 때만 다시 받는다.
#   DOCKER_BUILDKIT=1 docker build --build-arg COMMIT=$(git rev-parse HEAD) -t pob-app:<태그> .   (BuildKit 필요 — 캐시 마운트)

# ── 웹: expo export (API는 같은 주소의 /api) ──
FROM node:24-bookworm-slim AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error
COPY . .
ARG COMMIT=dev
# Expo 웹 내보내기는 @2x·@3x만 있는 그림(윤슬·장면)도 배율 없는 이름(…<hash>.png)으로 부른다 — 그 이름에 @3x(없으면 @2x)를 둔다.
# 앱 밖에서 읽는 처리방침·약관(/privacy, /terms)은 앱과 같은 글에서 뽑는다 (scripts/pwa/legal-pages.mjs).
# Metro 변환 캐시(os.tmpdir()/metro-cache)는 빌드 사이에 남긴다 — 바뀐 파일만 다시 변환해서 배포가 빨라진다
# (캐시 열쇠가 파일 내용·설정이라 결과는 같다. 서버 빌드 캐시가 지워지면 처음처럼 다 변환할 뿐)
RUN --mount=type=cache,id=pob-metro,target=/tmp/metro-cache \
    EXPO_NO_TELEMETRY=1 CI=1 EXPO_PUBLIC_API_BASE_URL=/api npx expo export --platform web --output-dir dist \
 && find dist/assets -name '*@3x.*' -o -name '*@2x.*' | sort -r | while read -r f; do \
      base=$(printf '%s' "$f" | sed -e 's/@[23]x\././'); [ -e "$base" ] || cp "$f" "$base"; \
    done \
 && node --no-warnings scripts/pwa/legal-pages.mjs dist \
 && printf '{"commit":"%s","builtAt":"%s"}\n' "$COMMIT" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > dist/version.json

# ── 서버: 번들(서버·마이그레이션·광장 검수·계정 삭제 요청). 타입 검사는 머지 전 PR 검사에서 한다 ──
FROM node:24-bookworm-slim AS server
WORKDIR /src/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error
COPY packages /src/packages
COPY server ./
RUN npm run bundle && npm prune --omit=dev --no-audit --no-fund

# ── 운영 ──
FROM node:24-bookworm-slim
# 서버의 하루(퀘스트 판·기록 날짜 기본값 todayIso)는 한국 시간이다 — 사용자가 모두 한국에 있다. 하루 상한(daily_usage)은
# 시간대와 상관없이 한국 시간으로 센다. Node의 ICU에 시간대 자료가 있어 tzdata 없이 된다
ENV TZ=Asia/Seoul \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    WEB_DIR=../dist \
    DATABASE_URL=file:/data/haru-dungeon.sqlite \
    PLAZA_PHOTO_DIR=/data/plaza-photos \
    AVATAR_DIR=/data/avatars
WORKDIR /app/server
COPY --from=server /src/server/package.json ./
COPY --from=server /src/server/node_modules ./node_modules
COPY --from=server /src/server/dist ./dist
COPY server/drizzle ./drizzle
COPY server/translations ./translations
COPY server/avatar-kit ./avatar-kit
COPY --from=web /src/dist /app/dist
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/index.js"]
