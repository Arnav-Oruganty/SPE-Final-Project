const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLogger } = require('../src/logger');

test('writes structured events to stdout and the configured log file', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'research-api-logs-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'app.ndjson');
  const output = [];
  const originalLog = console.log;
  console.log = (line) => output.push(line);

  const logger = createLogger(filePath);
  try {
    const event = { level: 'info', event: 'http_request', statusCode: 200 };
    logger.info(event);
    await logger.close();

    assert.deepEqual(output, [JSON.stringify(event)]);
    assert.equal(await fs.readFile(filePath, 'utf8'), `${JSON.stringify(event)}\n`);
  } finally {
    console.log = originalLog;
  }
});
