const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const test = require('node:test')
const path = require('node:path')

const adapter = path.join(__dirname, '..', 'bin', 'omarchy-q-provider')

function lifecycleProbe(scenario) {
  const probe = String.raw`
import importlib.machinery
import json
import os
import sys
import tempfile
import time

module = importlib.machinery.SourceFileLoader("q_provider", sys.argv[1]).load_module()
scenario = sys.argv[2]

def stopped(pid):
    try:
        with open(f"/proc/{pid}/stat", encoding="utf-8") as source:
            return source.read().split(") ", 1)[1][0] == "Z"
    except FileNotFoundError:
        return True

with tempfile.TemporaryDirectory(prefix="q-provider-lifecycle-") as work:
    child = os.path.join(work, "child.py")
    with open(child, "w", encoding="utf-8") as target:
        target.write("""import os, signal, sys, time
work, scenario = sys.argv[1:]
if scenario == 'parent-only':
    open(os.path.join(work, 'parent.pid'), 'w').write(str(os.getpid()))
    while True: time.sleep(1)
pid = os.fork()
if pid == 0:
    if scenario == 'ignores-term':
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
    open(os.path.join(work, 'grandchild.pid'), 'w').write(str(os.getpid()))
    while True: time.sleep(1)
open(os.path.join(work, 'parent.pid'), 'w').write(str(os.getpid()))
if scenario == 'parent-exits':
    time.sleep(.2)
    sys.exit(0)
while True: time.sleep(1)
""")

    errors = os.path.join(work, "errors")
    process, error_stream = module.spawn([sys.executable, child, work, scenario], errors)
    group = os.getpgid(process.pid) == process.pid
    try:
        if scenario == "parent-exits":
            process.wait(timeout=2)
        grandchild = None
        if scenario != "parent-only":
            deadline = time.monotonic() + 2
            grandchild_path = os.path.join(work, "grandchild.pid")
            while not os.path.exists(grandchild_path) and time.monotonic() < deadline:
                time.sleep(.01)
            if not os.path.exists(grandchild_path):
                raise RuntimeError("synthetic grandchild did not start")
            grandchild = int(open(grandchild_path, encoding="utf-8").read())
        started = time.monotonic()
        module.stop(process)
        elapsed = time.monotonic() - started
        if grandchild is not None:
            deadline = time.monotonic() + 2
            while not stopped(grandchild) and time.monotonic() < deadline:
                time.sleep(.01)
            if not stopped(grandchild):
                raise RuntimeError("synthetic grandchild survived cleanup")
        print(json.dumps({"elapsed": elapsed, "group": group}))
    finally:
        module.stop(process)
        error_stream.close()
`
  const result = spawnSync('python3', ['-c', probe, adapter, scenario], {
    encoding: 'utf8',
    timeout: 10_000
  })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

test('provider cancellation terminates the Q-owned process group', () => {
  const result = lifecycleProbe('cancel')
  assert.equal(result.group, true)
  assert.ok(result.elapsed < 2)
})

test('provider cleanup reaps a parent-only group without the TERM grace delay', () => {
  const result = lifecycleProbe('parent-only')
  assert.equal(result.group, true)
  assert.ok(result.elapsed < .3)
})

test('provider cleanup reaches a grandchild after its parent exits', () => {
  const result = lifecycleProbe('parent-exits')
  assert.equal(result.group, true)
})

test('provider cleanup kills a grandchild that ignores TERM', () => {
  const result = lifecycleProbe('ignores-term')
  assert.equal(result.group, true)
  assert.ok(result.elapsed >= .45, 'cleanup did not allow the TERM grace period')
  assert.ok(result.elapsed < 2)
})
