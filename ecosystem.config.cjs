module.exports = {
  apps: [{
    name: 'markdownmate',
    // MM-09: run the built server directly instead of `npm start`, which spawns
    // extra sh + npm processes.
    script: 'dist/index.js',
    env_file: '.env',
    env: {
      PORT: 5004,
      NODE_ENV: 'production',
      // LOG_FILE is not set here on purpose: the logger defaults to
      // <user's home>/logs/markdownmate.log, which is where log tooling reads
      // it on the reference deployment. Set it here or in .env to move it.
    },
    watch: false,
    instances: 1,
    exec_mode: 'fork'
  }]
}
