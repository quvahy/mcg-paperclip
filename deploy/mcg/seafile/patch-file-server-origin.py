from pathlib import Path
from sys import argv


target = Path(argv[1])
source = target.read_text()
anchor = "    got_host, got_port = _host_of(url)\n"
if source.count(anchor) != 1:
    raise RuntimeError("Seafile URL validation changed")

mapping = """    link = httpx.URL(url)
    upstream = httpx.URL(settings.server_url)
    # Route the public Seafile file-server origin through the pinned Docker upstream.
    if (
        upstream == httpx.URL("http://mcg-seafile")
        and link.scheme == "https"
        and link.host == "storage.maxcr.online"
        and link.port is None
        and not link.userinfo
        and link.path.startswith("/seafhttp/")
    ):
        url = str(link.copy_with(scheme=upstream.scheme, host=upstream.host))
"""
target.write_text(source.replace(anchor, mapping + anchor))
