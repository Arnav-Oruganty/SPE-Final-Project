const fs = require('node:fs');
const path = require('node:path');

function createLogger(filePath = process.env.APPLICATION_LOG_FILE) {
  let fileStream = null;
  if (filePath) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fileStream = fs.createWriteStream(filePath, { flags: 'a' });
    fileStream.on('error', (error) => {
      console.error(JSON.stringify({
        level: 'error',
        service: 'research-api',
        event: 'log_sink_failure',
        message: error.message
      }));
    });
  }

  function write(record, output) {
    const line = JSON.stringify(record);
    output(line);
    if (fileStream) fileStream.write(`${line}\n`);
  }

  return {
    info: (record) => write(record, (line) => console.log(line)),
    warn: (record) => write(record, (line) => console.warn(line)),
    error: (record) => write(record, (line) => console.error(line)),
    close: () => new Promise((resolve, reject) => {
      if (!fileStream) return resolve();
      fileStream.once('error', reject);
      fileStream.end(resolve);
    })
  };
}

module.exports = { createLogger };
