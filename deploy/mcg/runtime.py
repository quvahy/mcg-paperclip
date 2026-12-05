#!/usr/bin/env python3
"""Switch the single MCG instance between a qualified image and editable sources."""
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = Path('/opt/paperclip')
SOURCE = Path('/opt/mcg-paperclip')
IMAGE = ROOT / 'runtime-image'
OVERRIDE = ROOT / 'compose.override.yaml'
CREDENTIALS = ROOT / 'credentials/paperclip-test-board.json'
COMPOSE = ['docker', 'compose', '-p', 'paperclip', '-f', str(ROOT / 'compose.yaml'), '-f', str(OVERRIDE)]


def run(args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def api(path, method='GET', data=None):
    token = json.loads(CREDENTIALS.read_text())['credentials']['http://127.0.0.1:3100']['token']
    request = urllib.request.Request('http://127.0.0.1/api/' + path, method=method,
        data=json.dumps(data).encode() if data is not None else None,
        headers={'Host': 'maxcr.online', 'Origin': 'https://maxcr.online',
                 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=15) as response:
        return json.load(response)


def image_reference(image):
    if re.fullmatch(r'[a-f0-9]{40}', image):
        image = 'ghcr.io/quvahy/mcg-paperclip:sha-' + image
    if not re.fullmatch(r'ghcr\.io/quvahy/mcg-paperclip(?:@sha256:[a-f0-9]{64}|:sha-[a-f0-9]{40})', image):
        raise ValueError('Use a full commit SHA or immutable MCG image reference')
    return image


def prepare_image(image):
    image = image_reference(image)
    try:
        result = run(['docker', 'image', 'inspect', image], capture_output=True, text=True)
    except subprocess.CalledProcessError:
        run(['docker', 'pull', image])
        result = run(['docker', 'image', 'inspect', image], capture_output=True, text=True)
    info = json.loads(result.stdout)[0]
    digests = [value for value in info.get('RepoDigests', [])
               if re.fullmatch(r'ghcr\.io/quvahy/mcg-paperclip@sha256:[a-f0-9]{64}', value)]
    if '@sha256:' in image:
        if image not in digests:
            raise RuntimeError('The downloaded image does not match the requested digest')
    else:
        revision = (info['Config'].get('Labels') or {}).get('org.opencontainers.image.revision')
        if revision != image.rsplit('sha-', 1)[1] or len(digests) != 1:
            raise RuntimeError('Cannot verify the commit and digest of this release image')
        image = digests[0]
    return image, info['Id']


def overlay(mode, image):
    image = image_reference(image)
    name = 'compose.source.yaml' if mode == 'dev' else 'compose.mcg.yaml'
    template = (SOURCE / 'deploy/mcg' / name).read_text()
    template = template.replace('    image: ${MCG_PAPERCLIP_IMAGE:?Set the tested MCG image reference}\n', '', 1)
    return template.replace('  paperclip:\n', '  paperclip:\n    image: ' + json.dumps(image) + '\n', 1)


def atomic_write(path, text):
    temporary = path.with_name(path.name + '.new')
    temporary.write_text(text)
    os.replace(temporary, path)


def running_rows():
    result = run(['docker', 'exec', '-e', 'PGOPTIONS=-c default_transaction_read_only=on',
        'paperclip-db-1', 'sh', '-c',
        'psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select count(*) from heartbeat_runs where status=\'running\'"'],
        capture_output=True, text=True)
    return int(result.stdout.strip())


def status():
    result = run(['docker', 'inspect', 'paperclip-paperclip-1'], capture_output=True, text=True)
    container = json.loads(result.stdout)[0]
    health = api('health')
    source = subprocess.run(['git', '-C', str(SOURCE), 'rev-parse', 'HEAD'], capture_output=True, text=True)
    dirty = subprocess.run(['git', '-C', str(SOURCE), 'status', '--porcelain'], capture_output=True, text=True)
    return {'mode': 'dev' if any(m['Destination'] == '/app' for m in container['Mounts']) else 'prod',
            'image': container['Config']['Image'], 'imageId': container['Image'], 'status': health.get('status'),
            'sourceCommit': source.stdout.strip() if source.returncode == 0 else None,
            'sourceDirty': bool(dirty.stdout.strip()) if dirty.returncode == 0 else None,
            'commit': health.get('commit'), 'devServer': health.get('devServer')}


def switch(mode, image):
    # Resolve and pin before draining; a registry failure leaves the live app alone.
    image, expected_image = prepare_image(image)
    content = overlay(mode, image)
    if mode == 'dev':
        for relative in ['node_modules', 'packages/paperclip-runner/dist/bin/paperclip-runnerd']:
            if not (SOURCE / relative).exists():
                raise RuntimeError('Source dependencies are missing: ' + relative)
    old_override = OVERRIDE.read_text() if OVERRIDE.exists() else None
    try:
        current = status()
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, subprocess.CalledProcessError):
        current = {}
    dev = (current.get('devServer') or {}).get('enabled') is True
    if (old_override == content and current.get('status') == 'ok' and current.get('mode') == mode
            and dev == (mode == 'dev') and current.get('imageId') == expected_image):
        atomic_write(IMAGE, image + '\n')
        print(json.dumps(current))
        return
    drain = api('instance/task-drain')
    if drain.get('draining'):
        raise RuntimeError('Another task drain is already active')
    api('instance/task-drain', 'POST', {'ttlMs': 1800000})
    replaced = False
    try:
        deadline = time.monotonic() + 900
        while True:
            drain = api('instance/task-drain')
            if not drain.get('draining'):
                raise RuntimeError('Task drain expired before replacement')
            if drain.get('quiescent') and running_rows() == 0:
                break
            if time.monotonic() > deadline:
                raise RuntimeError('Active work did not drain within 15 minutes')
            time.sleep(3)
        atomic_write(OVERRIDE, content)
        try:
            run(COMPOSE + ['config', '-q'])
        except Exception:
            if old_override is None:
                OVERRIDE.unlink()
            else:
                atomic_write(OVERRIDE, old_override)
            raise
        replaced = True
        run(COMPOSE + ['up', '-d', '--no-deps', '--no-build', '--pull', 'never', 'paperclip'])
        run(['docker', 'exec', 'paperclip-nginx-1', 'nginx', '-t'])
        run(['docker', 'exec', 'paperclip-nginx-1', 'nginx', '-s', 'reload'])
        deadline = time.monotonic() + 240
        while True:
            try:
                actual = status()
                dev = (actual.get('devServer') or {}).get('enabled') is True
                if actual['status'] == 'ok' and actual['mode'] == mode and dev == (mode == 'dev'):
                    actual_image = json.loads(run(['docker', 'inspect', 'paperclip-paperclip-1'], capture_output=True, text=True).stdout)[0]['Image']
                    if actual_image != expected_image:
                        raise RuntimeError('Running image differs from the requested image')
                    break
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, subprocess.CalledProcessError):
                pass
            if time.monotonic() > deadline:
                raise RuntimeError('Replacement did not become healthy; inspect the selected image and override')
            time.sleep(3)
        api('instance/task-drain', 'DELETE')
        atomic_write(IMAGE, image + '\n')
        print(json.dumps(actual))
    except Exception:
        if not replaced:
            api('instance/task-drain', 'DELETE')
        # Never silently change images after an uncertain replacement.
        raise


def main():
    if len(sys.argv) not in (2, 3) or sys.argv[1] not in ('status', 'prod', 'dev'):
        raise ValueError('Usage: mcg status | dev | prod [full-commit-SHA or immutable-image]')
    if sys.argv[1] == 'status':
        print(json.dumps(status()))
        return
    if os.geteuid() != 0:
        raise RuntimeError('Run the switch as root on mcg-ai')
    with (ROOT / '.runtime.lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        mode = sys.argv[1]
        if mode == 'dev' and len(sys.argv) != 2:
            raise ValueError('dev uses the currently qualified runtime image')
        image = sys.argv[2] if len(sys.argv) == 3 else IMAGE.read_text().strip()
        overlay(mode, image)
        switch(mode, image)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        # HTTP error bodies, credentials and composed environment stay on the server.
        print('MCG runtime switch failed: ' + str(error), file=sys.stderr)
        sys.exit(1)
