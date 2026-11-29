# Test AI inference from the UI

Call `POST /ai/test` with no body, using the existing authenticated API
client (`withCredentials: true` and the normal `x-csrf-token` header).
Available on both local and hosted instances; not restricted to admins.

Example `200` response:

```json
{
  "provider": "chatgpt",
  "model": "<assigned model>",
  "thinkingEffort": "provider-default",
  "reply": "{\"reply\":\"I cannot observe my runtime configuration.\"}"
}
```

Show a **Test AI connection** button with a loading state and display the
result or API error. `reply` is the raw completion text (a JSON string);
the other fields are backend metadata, not claims made by the model.
Thinking effort is not explicitly configured, so the API reports
`provider-default` rather than guessing the provider's internal setting.

The request uses the authenticated user's ChatGPT connection when linked,
or Together AI when unlinked. It never falls back to Together if a linked
connection fails. It sends a real, small prompt and consumes usage.
