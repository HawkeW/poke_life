// Start `pnpm --filter @poke-life/desktop exec vite preview --host 127.0.0.1 --port 5194`
// after `pnpm web`, then run this from the repository root. Isolated browser data only.
const http = require('node:http')
const fixture = require('./exercise-browser-fixture.cjs')
const source = process.env.EXERCISE_SOURCE || 'http://127.0.0.1:5194'
const port = Number(process.env.EXERCISE_PREVIEW_PORT || 5195)
const script =
  fixture +
  ";if(localStorage.getItem('poke-life/exercise-muted')===null)localStorage.setItem('poke-life/exercise-muted','false');localStorage.setItem('qa/response-lost','true');"
http
  .createServer(async (req, res) => {
    try {
      const response = await fetch(source + req.url)
      res.statusCode = response.status
      res.setHeader('content-type', response.headers.get('content-type') || 'text/plain')
      if (req.url === '/')
        res.end((await response.text()).replace('<head>', '<head><script>' + script + '</script>'))
      else res.end(Buffer.from(await response.arrayBuffer()))
    } catch {
      res.writeHead(502).end('Start the production preview first')
    }
  })
  .listen(port, '127.0.0.1', () =>
    console.log(`Isolated rhythm preview: http://127.0.0.1:${port}/ (no native saves)`),
  )
