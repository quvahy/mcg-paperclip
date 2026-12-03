"""Check real Codex startup and its filesystem helper without model requests."""
import json
import os
from pathlib import Path
import selectors
import subprocess
import tempfile
import time

with tempfile.TemporaryDirectory(prefix='mcg-codex-check-') as temporary:
    env = dict(os.environ, HOME=temporary, CODEX_HOME=temporary + '/.codex')
    Path(env['CODEX_HOME']).mkdir()
    process = subprocess.Popen([
        'codex', '-c', 'default_permissions="mcg-check"', '-c',
        'permissions.mcg-check.filesystem={":root"="none",":minimal"="read",":workspace_roots"={"."="write"}}',
        'app-server',
    ], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        env=env, cwd=temporary, text=True, bufsize=1)
    selector = selectors.DefaultSelector()
    selector.register(process.stdout, selectors.EVENT_READ, 'stdout')
    selector.register(process.stderr, selectors.EVENT_READ, 'stderr')
    events = []

    def send(message):
        process.stdin.write(json.dumps(message) + '\n')
        process.stdin.flush()

    def response(identifier):
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            for key, _ in selector.select(timeout=1):
                line = key.fileobj.readline()
                if not line:
                    selector.unregister(key.fileobj)
                    continue
                if key.data == 'stderr':
                    events.append({'stderr': line.strip()})
                    continue
                event = json.loads(line)
                events.append(event)
                if event.get('id') == identifier:
                    assert 'error' not in event, event
                    return event['result']
            assert process.poll() is None, events
        raise AssertionError('Codex response timeout')

    try:
        send({'id': 1, 'method': 'initialize', 'params': {
            'clientInfo': {'name': 'mcg-bwrap-check', 'version': '1'},
            'capabilities': {'experimentalApi': True}}})
        response(1)
        send({'method': 'initialized', 'params': {}})
        send({'id': 2, 'method': 'thread/start', 'params': {
            'cwd': temporary, 'approvalPolicy': 'never', 'ephemeral': True}})
        result = response(2)
        assert result.get('thread', {}).get('id'), result
        warnings = [event for event in events if
                    'could not find bubblewrap' in json.dumps(event).lower()]
        assert not warnings, warnings
        print('PASS: Codex initialized, restricted thread started, no missing-bubblewrap warning')
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        selector.close()
