// Local MCP integration fixture. No network services or user files are accessed.
import readline from 'node:readline'
import http from 'node:http'
let calls = 0
async function handle(message) {
  if (message.id == null) return null
  let result
  if (message.method === 'initialize')
    result = {
      protocolVersion: message.params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: 'Defrag integration fixture', version: '1.0.0' },
    }
  else if (message.method === 'tools/list')
    result = {
      tools: [
        {
          name: 'echo_fixture',
          description: 'Return the supplied test text and increment the fixture call count.',
          inputSchema: {
            type: 'object',
            properties: { text: { type: 'string' } },
            required: ['text'],
          },
        },
        {
          name: 'slow_fixture',
          description: 'Wait briefly to test cancellation.',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
    }
  else if (message.method === 'tools/call') {
    calls++
    if (message.params.name === 'slow_fixture') await new Promise((r) => setTimeout(r, 15000))
    result = {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ text: message.params.arguments?.text || '', calls }),
        },
      ],
      isError: false,
    }
  } else if (message.method === 'ping') result = {}
  else
    return { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } }
  return { jsonrpc: '2.0', id: message.id, result }
}
if (process.argv.includes('--http')) {
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405)
      res.end()
      return
    }
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 100000) {
        res.writeHead(413)
        res.end()
        return
      }
    }
    try {
      const result = await handle(JSON.parse(body))
      if (!result) {
        res.writeHead(202)
        res.end()
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(result))
    } catch {
      res.writeHead(400)
      res.end()
    }
  })
  server.listen(Number(process.env.MCP_FIXTURE_PORT || 19925), '127.0.0.1', () =>
    console.log('MCP HTTP fixture ready'),
  )
} else {
  const input = readline.createInterface({ input: process.stdin })
  input.on('line', async (line) => {
    try {
      const result = await handle(JSON.parse(line))
      if (result) process.stdout.write(JSON.stringify(result) + '\n')
    } catch {}
  })
  input.on('close', () => process.exit(0))
}
