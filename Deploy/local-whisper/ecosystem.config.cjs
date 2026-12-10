module.exports = {
  apps: [
    {
      name: "local-whisper",
      cwd: "/opt/bot/local-whisper",
      script: "/opt/bot/local-whisper/.venv/bin/python",
      args: "server.py",
      interpreter: "none",
      env: {
        WHISPER_HOST: "127.0.0.1",
        WHISPER_PORT: "8090",
        WHISPER_MODEL: "medium",
        WHISPER_DEVICE: "cpu",
        WHISPER_COMPUTE: "int8",
        WHISPER_LANGUAGE: "it",
        WHISPER_BEAM: "1",
        WHISPER_VAD: "0",
        WHISPER_QUIET_HTTP: "1",
      },
      max_memory_restart: "3200M",
      restart_delay: 4000,
    },
  ],
};
