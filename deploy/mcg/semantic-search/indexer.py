#!/usr/bin/env python3
import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

MEILI_URL = os.environ.get("MEILISEARCH_URL", "http://meilisearch:7700").rstrip("/")
MEILI_KEY = os.environ.get("MEILISEARCH_API_KEY", "")
INDEX = os.environ.get("MEILISEARCH_INDEX", "mcg-wiki")
WIKI_ROOT = Path(os.environ.get("WIKI_ROOT", "/wiki/spaces/mcg/wiki"))
PATH_PREFIX = os.environ.get("WIKI_PATH_PREFIX", "wiki").strip("/")
COMPANY_ID = os.environ.get("COMPANY_ID", "")
WIKI_ID = os.environ.get("WIKI_ID", "default")
SPACE_SLUG = os.environ.get("SPACE_SLUG", "mcg")
STATE_FILE = Path(os.environ.get("STATE_FILE", "/state/index-state.json"))
MAX_CHARS = 3200
OVERLAP_CHARS = 300
HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*$")


def request(method, path, body=None, expected=(200, 201, 202, 204)):
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    headers = {"Content-Type": "application/json"}
    if MEILI_KEY:
        headers["Authorization"] = f"Bearer {MEILI_KEY}"
    req = urllib.request.Request(f"{MEILI_URL}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as response:
            payload = response.read()
            if response.status not in expected:
                raise RuntimeError(f"Meilisearch returned HTTP {response.status}: {payload[:500]!r}")
            return json.loads(payload) if payload else {}
    except urllib.error.HTTPError as error:
        payload = error.read().decode(errors="replace")
        if error.code in expected:
            return json.loads(payload) if payload else {}
        raise RuntimeError(f"Meilisearch returned HTTP {error.code}: {payload[:1000]}") from error


def wait_ready():
    while True:
        try:
            request("GET", "/health")
            return
        except Exception as error:
            print(f"Waiting for Meilisearch: {error}", flush=True)
            time.sleep(5)


def wait_task(result, timeout=1800):
    uid = result.get("taskUid")
    if uid is None:
        return result
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        task = request("GET", f"/tasks/{uid}")
        if task.get("status") == "succeeded":
            return task
        if task.get("status") in {"failed", "canceled"}:
            raise RuntimeError(f"Meilisearch task {uid} {task.get('status')}: {task.get('error')}")
        time.sleep(1)
    raise TimeoutError(f"Meilisearch task {uid} did not finish in {timeout} seconds")


def configure_index():
    try:
        wait_task(request("POST", "/indexes", {"uid": INDEX, "primaryKey": "id"}))
    except RuntimeError as error:
        if "index_already_exists" not in str(error):
            raise
    settings = {
        "searchableAttributes": ["title", "heading", "content", "path"],
        "displayedAttributes": ["id", "companyId", "wikiId", "spaceSlug", "path", "title", "heading", "lineStart", "lineEnd", "content", "contentHash"],
        "filterableAttributes": ["companyId", "wikiId", "spaceSlug", "path", "contentHash"],
        "localizedAttributes": [{"locales": ["rus", "eng"], "attributePatterns": ["title", "heading", "content"]}],
        "embedders": {
            "multilingual": {
                "source": "huggingFace",
                "model": "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2",
                "pooling": "useModel",
                "documentTemplate": "{{doc.title}}\n{{doc.heading}}\n{{doc.content}}",
                "documentTemplateMaxBytes": 4000,
            }
        },
    }
    wait_task(request("PATCH", f"/indexes/{urllib.parse.quote(INDEX)}/settings", settings))


def title_from(path, text):
    for line in text.splitlines():
        match = re.match(r"^#\s+(.+?)\s*$", line)
        if match:
            return match.group(1)
    return path.stem.replace("_", " ")


def section_ranges(lines):
    starts = []
    for index, line in enumerate(lines):
        match = HEADING.match(line)
        if match:
            starts.append((index, match.group(2).strip()))
    if not starts or starts[0][0] != 0:
        starts.insert(0, (0, ""))
    for position, (start, heading) in enumerate(starts):
        end = starts[position + 1][0] if position + 1 < len(starts) else len(lines)
        yield start, end, heading


def chunk_lines(lines, start, end):
    cursor = start
    while cursor < end:
        size = 0
        stop = cursor
        last_blank = None
        while stop < end:
            next_size = size + len(lines[stop]) + 1
            if next_size > MAX_CHARS and stop > cursor:
                break
            size = next_size
            if not lines[stop].strip():
                last_blank = stop + 1
            stop += 1
        if stop < end and last_blank and last_blank > cursor:
            stop = last_blank
        if stop <= cursor:
            stop = cursor + 1
        yield cursor, stop
        if stop >= end:
            return
        overlap = 0
        next_cursor = stop
        while next_cursor > cursor and overlap < OVERLAP_CHARS:
            next_cursor -= 1
            overlap += len(lines[next_cursor]) + 1
        cursor = max(cursor + 1, next_cursor)


def chunks_for(path):
    text = path.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    logical = f"{PATH_PREFIX}/{path.relative_to(WIKI_ROOT).as_posix()}"
    title = title_from(path, text)
    content_hash = hashlib.sha256(text.encode()).hexdigest()
    chunks = []
    for section_start, section_end, heading in section_ranges(lines):
        for start, end in chunk_lines(lines, section_start, section_end):
            content = "\n".join(lines[start:end]).strip()
            if not content:
                continue
            chunk_id = hashlib.sha256(f"{COMPANY_ID}\0{SPACE_SLUG}\0{logical}\0{start}\0{content_hash}".encode()).hexdigest()
            chunks.append({
                "id": chunk_id,
                "companyId": COMPANY_ID,
                "wikiId": WIKI_ID,
                "spaceSlug": SPACE_SLUG,
                "path": logical,
                "title": title,
                "heading": heading or title,
                "lineStart": start + 1,
                "lineEnd": end,
                "content": content,
                "contentHash": content_hash,
            })
    return content_hash, chunks


def filter_value(value):
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def delete_path(logical_path):
    result = request("POST", f"/indexes/{urllib.parse.quote(INDEX)}/documents/delete", {"filter": f"path = {filter_value(logical_path)}"})
    wait_task(result)


def add_documents(documents):
    for offset in range(0, len(documents), 100):
        batch = documents[offset:offset + 100]
        result = request("POST", f"/indexes/{urllib.parse.quote(INDEX)}/documents?primaryKey=id", batch)
        wait_task(result)


def load_state():
    try:
        return json.loads(STATE_FILE.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def save_state(state):
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    temporary = STATE_FILE.with_suffix(".tmp")
    temporary.write_text(json.dumps(state, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    temporary.replace(STATE_FILE)


def sync_once():
    state = load_state()
    paths = sorted(WIKI_ROOT.rglob("*.md"))
    current = {f"{PATH_PREFIX}/{path.relative_to(WIKI_ROOT).as_posix()}": path for path in paths}
    for logical_path in sorted(set(state) - set(current)):
        delete_path(logical_path)
        del state[logical_path]
        print(f"Removed {logical_path}", flush=True)
    for logical_path, path in current.items():
        raw_hash = hashlib.sha256(path.read_bytes()).hexdigest()
        if state.get(logical_path) == raw_hash:
            continue
        content_hash, documents = chunks_for(path)
        delete_path(logical_path)
        add_documents(documents)
        state[logical_path] = content_hash
        save_state(state)
        print(f"Indexed {logical_path}: {len(documents)} chunks", flush=True)
    save_state(state)
    return len(current)


def self_test():
    lines = ["# Заголовок", "", "Первый абзац", "", "## Раздел", "", "Второй абзац"]
    assert list(section_ranges(lines)) == [(0, 4, "Заголовок"), (4, 7, "Раздел")]
    assert list(chunk_lines(lines, 0, len(lines))) == [(0, len(lines))]
    assert filter_value('a"b') == '"a\\"b"'


def main():
    self_test()
    wait_ready()
    configure_index()
    while True:
        try:
            count = sync_once()
            print(f"Wiki sync complete: {count} files", flush=True)
        except Exception as error:
            print(f"Wiki sync failed: {error}", flush=True)
        time.sleep(30)


if __name__ == "__main__":
    main()
