FROM python:3.13.5-slim

RUN pip install --no-cache-dir markitdown-mcp==0.0.1a8

USER 65534:65534
ENTRYPOINT ["markitdown-mcp"]
CMD ["--http", "--host", "0.0.0.0", "--port", "3001"]
