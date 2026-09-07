const assert = require('node:assert/strict')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const test = require('node:test')

const acquire = path.join(__dirname, '..', 'bin', 'omarchy-q-acquire')

test('web acquisition ignores hidden fallbacks and page chrome', () => {
  const probe = [
    'import email.message',
    'import importlib.machinery',
    'import importlib.util',
    'import sys',
    '',
    'loader = importlib.machinery.SourceFileLoader("q_acquire_test", sys.argv[1])',
    'spec = importlib.util.spec_from_loader(loader.name, loader)',
    'module = importlib.util.module_from_spec(spec)',
    'loader.exec_module(module)',
    '',
    'headers = email.message.Message()',
    'headers["Content-Type"] = "text/html; charset=utf-8"',
    'body = b"""<!doctype html>',
    '<html><head>',
    '  <title>Plugin details</title>',
    '  <meta name="description" content="Generic marketplace description.">',
    '</head><body>',
    '  <nav>Marketplace navigation that is not this resource.</nav>',
    '  <main>',
    '    <div>Loading</div>',
    '    <section hidden><h1>Plugin not found</h1><p>Stale fallback content.</p></section>',
    '    <section aria-hidden="true">Assistive fallback content.</section>',
    '    <section style="display: none">Styled fallback content.</section>',
    '  </main>',
    '  <footer>Footer chrome.</footer>',
    '</body></html>"""',
    '',
    'title, description, content = module.web_text(headers, body)',
    'assert title == "Plugin details"',
    'assert description == "Generic marketplace description."',
    'assert content == "Loading"',
    '',
    'module.https_get_once = lambda _url, _deadline: (200, headers, body)',
    'result = module.acquire_web("https://public.example.test/plugin")',
    'assert result["content"] == "Loading"',
    'assert result["safe_mode_limited"] is True',
    'assert result["limitation"] == "thin-web-page"',
  ].join('\n')
  const result = spawnSync('python3', ['-c', probe, acquire], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
})
