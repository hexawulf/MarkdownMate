import winston from 'winston';
import path from 'path';
import os from 'os';
import fs from 'fs';

// Default log file: <user's home>/logs/markdownmate.log. Overridable via
// LOG_FILE (MM-09). The default stays under the account that runs the server,
// so it is writable for any operator, not just this project's original host;
// external log tooling that tails the file should set LOG_FILE explicitly.
const centralizedLogFile =
  process.env.LOG_FILE || path.join(os.homedir(), 'logs', 'markdownmate.log');

// Ensure the target log directory exists
const centralizedLogDir = path.dirname(centralizedLogFile);
if (!fs.existsSync(centralizedLogDir)) {
  fs.mkdirSync(centralizedLogDir, { recursive: true });
}

const { combine, timestamp, json, errors, colorize, printf } = winston.format;

const logger = winston.createLogger({
  level: 'info',
  format: combine(
    timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    errors({ stack: true }),
    json()
  ),
  defaultMeta: { service: 'markdownmate' },
  transports: [
    // Bounded: at most 5 files of 10 MB (LOGGING-001). `tailable` keeps the
    // newest entries in LOG_FILE itself, so tools that tail it keep working.
    new winston.transports.File({
      filename: centralizedLogFile,
      maxsize: 10 * 1024 * 1024,
      maxFiles: 5,
      tailable: true,
    }),
  ],
});

// Console output in development mode
if (process.env.NODE_ENV !== 'production') {
  logger.add(
    new winston.transports.Console({
      format: combine(
        colorize(),
        timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        printf(({ level, message, timestamp, stack, service }) => {
          let logMessage = `${timestamp} ${level} [${service}]: ${message}`;
          if (stack) {
            logMessage += `\n${stack}`;
          }
          return logMessage;
        })
      ),
    })
  );
}

export default logger;
