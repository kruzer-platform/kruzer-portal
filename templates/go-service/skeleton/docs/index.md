# ${{ values.name }}

${{ values.description }}

## Endpoints

| Path | What |
|---|---|
| `GET /hello?name=<name>` | Example endpoint: replace it with the service's API |
| `GET /healthz` | Liveness: the process is up |
| `GET /readyz` | Readiness: ready to receive traffic |
| `GET /metrics` | Prometheus metrics (scraped by the platform) |
{% if values.withMcp %}| `POST /mcp` | MCP endpoint (Streamable HTTP): tools for agents |
{% endif %}
## Run it

```sh
make run          # on :8080
make verify       # format, vet, lint and tests
```

How to work in this repo: [AGENTS.md](https://github.com/${{ values.org }}/${{ values.name }}/blob/main/AGENTS.md).
