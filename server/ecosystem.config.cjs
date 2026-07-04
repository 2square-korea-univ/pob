/**
 * pm2 설정 — 맥미니 셀프호스팅용.
 * 사용: pm2 start ecosystem.config.cjs && pm2 save
 * (부팅 자동 시작: pm2 startup 안내를 따르거나 docs/SELF_HOSTING_MAC_MINI.md의 launchd 예시 사용)
 */
module.exports = {
  apps: [
    {
      name: 'haru-dungeon-api',
      cwd: __dirname,
      script: 'npm',
      args: 'run start',
      env: {
        NODE_ENV: 'production',
      },
      max_restarts: 10,
      restart_delay: 3000,
      out_file: './data/logs/api.out.log',
      error_file: './data/logs/api.err.log',
      time: true,
    },
  ],
};
