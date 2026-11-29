# Link a ChatGPT subscription

The local and hosted Synaptic APIs must use the same `DB_URI` and `DB_NAME`.
Sign into the same Synaptic account on both. The account ID is the connection
key. After sign-in, Synaptic assigns the first visible model in the account's
ChatGPT catalog. The user does not need to pick a model.

## Frontend handoff

Build this as an **AI provider** section in the signed-in user's settings.
Keep the existing Synaptic login. The encryption key and OAuth tokens belong
on the API servers; the frontend never reads or supplies them.

| Action                                | API request                    | Success response                                                                                  |
| ------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------- |
| Load settings                         | `GET /chatgpt`                 | `200` · `{ "linked": true, "model": "<assigned model>" }` or `{ "linked": false, "model": null }` |
| Link or reconnect, **local API only** | `POST /chatgpt/link` (no body) | `201` · `{ "url": "…" }`                                                                          |
| Unlink                                | `DELETE /chatgpt`              | `200` · `{ "revoked": true }` or `{ "revoked": false }`                                           |

Use the existing authenticated API client. For cross-origin cookie requests,
include credentials (`withCredentials: true` in Angular). Mutations need the
`x-csrf-token` header matching the target API's `csrf_token` cookie.

- **Unlinked:** Show Together AI as active. In the local frontend, offer
  **Link ChatGPT**. In the hosted frontend, direct the user to their local
  instance to link; the hosted API does not start sign-in.
- **Returning from sign-in:** Open the returned authorization URL as a browser
  navigation. The callback returns `204`; it does not redirect to settings
  or notify the hosted tab. Provide a **Refresh connection** action that
  calls `GET /chatgpt` when the user returns.
- **Linked:** Show ChatGPT as active and offer **Unlink**. The model is
  informational; older links with `model: null` are assigned one on their
  first AI request. Learning-session requests stay unchanged: do not send a
  provider, model, or user ID. On inference failure, surface the API error.
- **After unlink:** Refresh settings. Even if `revoked` is false, the Synaptic
  connection is gone; tell the user they can finish revocation in ChatGPT.

## Configure the instances

- **Both:** Set `CHATGPT_ENCRYPTION_KEY` to the same secret, generated once
  with `openssl rand -hex 32`. Store it outside MongoDB and source control.
  Replacing it makes existing grants unreadable.
- **Local only:** Set `CHATGPT_LOCAL_LINK=true`. Generate a UUIDv4 once
  (`node -p 'crypto.randomUUID()'`), prefix it with `urn:uuid:`, and save
  that value as `CHATGPT_HOST_ID`.
- **Hosted:** Leave `CHATGPT_LOCAL_LINK` unset. Keep `TOGETHER_API_KEY` and
  `AI_MODEL` configured for users without a ChatGPT connection.

## Connect and use ChatGPT

1. Sign into the local API using `http://127.0.0.1:<PORT>` in the browser.
   Use that exact host so the OAuth callback receives the local login cookie.
2. Send `POST /chatgpt/link` with the normal session cookie and `x-csrf-token`
   header. Navigate the same browser to the returned `url` and approve plan
   usage. OpenAI redirects to the local API. A `204` callback response means
   encrypted grant and assigned model have been saved. Repeat this flow to
   reconnect if the assigned model becomes unavailable.
3. Use the normal learning-session endpoints. Both live question generation
   and written-answer grading use the assigned model. If ChatGPT fails, the
   API returns an error without sending the user's prompt to Together.
4. `DELETE /chatgpt` with the CSRF header removes the user's connection.
   Future requests use Together. If `revoked` is false, Synaptic could not
   confirm remote revocation; disconnect the app in ChatGPT settings.

The local instance can be stopped after linking. Token refreshes are
serialized in MongoDB. A concurrent request during refresh may receive
`409`; retry after the update completes.

See OpenAI's [self-hosted VM guide](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms)
for the loopback authorization flow.
