# Production logging on Cloud Run

Operational events are single-line JSON on stdout. Cloud Run ingests these
automatically; no logging SDK or extra service account permissions are needed.
Nest startup logs also use JSON.

The displayed `message` is human-readable (for example, **ChatGPT Connection
Lookup**). The `event` field keeps its stable identifier
(`chatgpt.connection.lookup`) for filters and alerts.

## Configuration

Set `GOOGLE_CLOUD_PROJECT` to the Cloud Run project's ID (not its number).
`GCLOUD_PROJECT` is accepted as a fallback. Cloud Run does not necessarily
populate these environment variables for your application.

When a request includes a valid `X-Cloud-Trace-Context`, logs carry Google's
special trace/span fields and appear alongside the corresponding request log.
Without the header or project setting, request-ID correlation still works.
Tracing fields correlate logs; they do not create exported tracing spans.

Every request receives a generated `X-Request-ID` response header, exposed
through CORS for the frontend. Include it in bug reports. Do not share auth
cookies, callback query strings, or tokens.

## Events

| Event | Useful fields |
| --- | --- |
| `http.request.completed` | `method`, route template, final `status`, `durationMs`, `requestId` |
| `http.request.aborted` | Route, duration; status omitted because no completed response exists |
| `http.request.failed` | `status`, exception type, stack frames for server failures |
| `ai.request.started` | Provider, requested model, operation |
| `ai.request.completed` | Provider, model, total duration including credential resolution |
| `ai.request.failed` | Operation, total duration, safe error diagnostics |
| `ai.provider.connected` | ChatGPT provider request ID when supplied |
| `ai.provider.failed` | Provider, model, upstream status/code/request ID when supplied |
| `ai.stream.failed` | Terminal provider error code without the provider message |
| `ai.stream.incomplete` | Provider, model, operation |
| `ai.stream.finished` | Stream duration and whether a completion event arrived |
| `chatgpt.connection.lookup` | Whether a link exists and database lookup duration |
| `chatgpt.refresh.started` / `completed` / `failed` | Renewal outcome, duration and safe diagnostics |
| `chatgpt.refresh.busy` | Another instance or request holds the refresh lock |

HTTP completion logs use INFO for success, WARNING for 4xx, and ERROR for
5xx/aborts. Server exceptions also produce a diagnostic event. The completion
event is emitted once per response, including auth, CSRF, and throttling
failures. Unexpected errors retain stack frames but omit messages because
dependency errors can contain credentials or database query values.

App logs exclude query strings, raw URL parameters, headers, bodies, tokens,
prompts, and model outputs. Unknown routes use `<unmatched>`. MongoDB AI
completion records remain separate and retain their existing content.

Cloud Run's platform request logs are separate from these app logs and may
include request URLs/query strings; review their access and retention,
especially for OAuth callbacks.

## Logs Explorer examples

Replace `synaptic-api` with your deployed service name:

```text
resource.type="cloud_run_revision"
resource.labels.service_name="synaptic-api"
severity>=ERROR
```

Find all app events for a request:

```text
resource.type="cloud_run_revision"
jsonPayload.requestId="<X-Request-ID>"
```

Investigate provider failures:

```text
resource.type="cloud_run_revision"
jsonPayload.event=("ai.provider.failed" OR "ai.stream.failed")
```

After deploying, call `POST /ai/test` while authenticated. Check its
`X-Request-ID`, find the completed request and AI events, then open the
associated trace/request log. Also try an unauthenticated protected GET:
its completion should show `401`, not `500`.

Use Cloud Run's built-in request metrics for alerts on 5xx rate and latency.
Add log-based alerts for sustained provider failures or refresh failures if
needed. This change does not create alerting policies.
