// Local-only stand-in for the hosted composite smoke test. Never log PR data.
import { createServer } from 'node:http';
import process from 'node:process';

const server = createServer(async (request, response) => {
  if (
    request.method !== 'POST' ||
    request.url !== '/chat/completions' ||
    request.headers.authorization
  ) {
    response.writeHead(400).end();
    return;
  }
  try {
    let body = '';
    for await (const chunk of request) body += chunk;
    const payload = JSON.parse(body);
    if (
      payload?.max_tokens !== 8192 ||
      payload.response_format?.json_schema?.strict !== true ||
      payload.reasoning_effort !== 'low'
    ) {
      response.writeHead(400).end();
      return;
    }
  } catch {
    response.writeHead(400).end();
    return;
  }
  const content = JSON.stringify({
    summary: 'Synthetic response from the runner-local fixture.',
    riskLevel: 'unknown',
    findings: [],
  });
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }));
});
server.listen(0, '127.0.0.1', () => {
  process.stdout.write('http://127.0.0.1:' + server.address().port + '\n');
});
