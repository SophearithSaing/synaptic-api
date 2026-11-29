# Link a ChatGPT subscription

The local and hosted Synaptic APIs must use the same `DB_URI` and `DB_NAME`.
Sign into the same Synaptic account on both. The account ID is the connection
key; neither a session request nor a model selection accepts a user ID.

## Configure the instances

- **Both:** Set `CHATGPT_ENCRYPTION_KEY` to the same secret, generated once
  with `openssl rand -hex 32`. Store it outside MongoDB and source control.
  Replacing it makes existing grants unreadable.
- **Local only:** Set `CHATGPT_LOCAL_LINK=true`. Generate a UUIDv4 once
  (`node -p 'crypto.randomUUID()'`), prefix it with `urn:uuid:`, and save
  that value as `CHATGPT_HOST_ID`.
- **Hosted:** Leave `CHATGPT_LOCAL_LINK` unset. Keep `TOGETHER_API_KEY` and
  `AI_MODEL` configured for users without a ChatGPT connection.

## Connect and choose a model

1. Sign into the local API using `http://127.0.0.1:<PORT>` in the browser.
   Use that exact host so the OAuth callback receives the local login cookie.
2. Send `POST /chatgpt/link` with the normal session cookie and `x-csrf-token`
   header. Navigate the same browser to the returned `url` and approve plan
   usage. OpenAI redirects to the local API. A `204` callback response means
   the encrypted grant has been saved. Repeat this flow to reconnect.
3. On the hosted API, `GET /chatgpt/models` returns the linked account's
   visible `{ id, name }` choices. Send `PUT /chatgpt/model` with
   `{ "model": "<id>" }` and the CSRF header. `GET /chatgpt` returns only
   `{ linked, model }`.
4. Use the normal learning-session endpoints. Both live question generation
   and written-answer grading use the selected model. If a linked user has
   no selected model, or ChatGPT fails, the request returns an error. It
   never sends that user's prompt to Together as a fallback.
5. `DELETE /chatgpt` with the CSRF header removes the user's connection.
   Future requests use Together. If `revoked` is false, Synaptic could not
   confirm remote revocation; disconnect the app in ChatGPT settings.

The local instance can be stopped after linking. Token refreshes are
serialized in MongoDB. A concurrent request during refresh may receive
`409`; retry after the update completes.

See OpenAI's [self-hosted VM guide](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms)
for the loopback authorization flow.
