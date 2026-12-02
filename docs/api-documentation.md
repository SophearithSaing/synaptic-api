# Synaptic API Documentation

This document describes the currently implemented HTTP API in `synaptic-api` for
frontend integration.

## Runtime basics

- Default base URL: `http://localhost:3000` unless `PORT` is set.
- Protected routes use the `access_token` HttpOnly cookie.
- Bearer tokens are still accepted for API testing.
- Browser clients must send requests with credentials enabled.
- Mutating requests require a CSRF token header.
- Validation strips and rejects unknown DTO fields.
- CORS allows `CLIENT_URL`, defaulting to `http://localhost:4200`, with
  credentials enabled.

## Authentication

Authentication is cookie-based for browser clients. Login, registration, and
refresh responses set these cookies:

| Cookie          | HttpOnly | Purpose                                                  |
| --------------- | -------- | -------------------------------------------------------- |
| `access_token`  | Yes      | Short-lived JWT used for protected routes.               |
| `refresh_token` | Yes      | Long-lived opaque session token used by `/auth/refresh`. |
| `csrf_token`    | No       | Read by the frontend and sent as `X-CSRF-Token`.         |

The API does not return access or refresh tokens in JSON responses. Protected
requests can also use `Authorization: Bearer <access_token>` for API testing.

JWT-protected requests attach this user shape server-side:

```ts
{
  email: string;
  username: string;
  role: 'user' | 'admin';
  userId: string;
}
```

Admin routes require `role: 'admin'`.

### CSRF requirements

Call `GET /auth/csrf` before mutating requests. The response sets a readable
`csrf_token` cookie and returns the same token in JSON. For every mutating
request, send the token in this header:

```http
X-CSRF-Token: <csrf_token>
```

This applies to `POST`, `PUT`, `PATCH`, and `DELETE` requests. `GET`, `HEAD`,
and `OPTIONS` requests do not require the CSRF header.

## Endpoint summary

| Method   | Path                           | Auth | Role       | Purpose                                                        |
| -------- | ------------------------------ | ---- | ---------- | -------------------------------------------------------------- |
| `GET`    | `/`                            | No   | Any        | Health/welcome response.                                       |
| `GET`    | `/auth/csrf`                   | No   | Any        | Create a CSRF token cookie.                                    |
| `POST`   | `/auth/register`               | No   | Any        | Register, create auth cookies, and log in.                     |
| `POST`   | `/auth/login`                  | No   | Any        | Login with username/email and create auth cookies.             |
| `GET`    | `/auth/me`                     | Yes  | User/Admin | Return current authenticated user.                             |
| `POST`   | `/auth/refresh`                | No   | Any        | Rotate refresh session and auth cookies.                       |
| `POST`   | `/auth/logout`                 | No   | Any        | Revoke current refresh session and clear auth cookies.         |
| `GET`    | `/ai/logs`                     | Yes  | Admin      | List paginated AI completion logs.                             |
| `POST`   | `/ai/test`                     | Yes  | User/Admin | Test inference using the current user's AI provider.           |
| `GET`    | `/chatgpt`                     | Yes  | User/Admin | Read the current user's connection status and assigned model.  |
| `POST`   | `/chatgpt/link`                | Yes  | User/Admin | Start local ChatGPT authorization or reconnection.             |
| `GET`    | `/chatgpt/callback`            | Yes  | User/Admin | Complete the local OAuth callback.                            |
| `DELETE` | `/chatgpt`                     | Yes  | User/Admin | Remove the current user's connection and attempt revocation.   |
| `POST`   | `/categories/category/create`  | Yes  | Admin      | Create category.                                               |
| `GET`    | `/categories/categories`       | Yes  | User/Admin | List categories.                                               |
| `GET`    | `/categories/:id`              | Yes  | User/Admin | Get category by ID.                                            |
| `DELETE` | `/categories/:id`              | Yes  | Admin      | Delete category by ID.                                         |
| `POST`   | `/topics/create`               | Yes  | Admin      | Create topic.                                                  |
| `GET`    | `/topics`                      | Yes  | User/Admin | List topics.                                                   |
| `GET`    | `/topics/:id`                  | Yes  | User/Admin | Get topic by ID.                                               |
| `DELETE` | `/topics/:id`                  | Yes  | Admin      | Delete topic by ID.                                            |
| `POST`   | `/questions/create`            | Yes  | Admin      | Create question sets.                                          |
| `PATCH`  | `/questions/update`            | Yes  | Admin      | Update question sets in bulk.                                  |
| `PATCH`  | `/questions/:id`               | Yes  | Admin      | Update question set.                                           |
| `DELETE` | `/questions/:id`               | Yes  | Admin      | Delete question set by ID.                                     |
| `GET`    | `/questions/topic/:slug`       | Yes  | User/Admin | Get question sets by topic slug.                               |
| `GET`    | `/questions/:id`               | Yes  | User/Admin | Get question set by ID.                                        |
| `POST`   | `/sessions/start`              | Yes  | User/Admin | Start session and return session ID plus level 0 question set. |
| `GET`    | `/sessions/in-progress`        | Yes  | User/Admin | List active sessions for the current user.                     |
| `DELETE` | `/sessions/:id`                | Yes  | User/Admin | Delete owned session by ID.                                    |
| `POST`   | `/sessions/continue`           | Yes  | User/Admin | Return current-level question set.                             |
| `POST`   | `/sessions/submit-answer`      | Yes  | User/Admin | Submit answers and receive feedback.                           |
| `POST`   | `/sessions/live/start`         | Yes  | User/Admin | Start live session and return one pending question.            |
| `GET`    | `/sessions/live/in-progress`   | Yes  | User/Admin | List active live sessions for the current user.                |
| `DELETE` | `/sessions/live/:id`           | Yes  | User/Admin | Delete owned live session by ID.                               |
| `POST`   | `/sessions/live/continue`      | Yes  | User/Admin | Return current or next pending live question.                  |
| `POST`   | `/sessions/live/reject`        | Yes  | User/Admin | Reject pending live question and return replacement.           |
| `POST`   | `/sessions/live/submit-answer` | Yes  | User/Admin | Submit one live answer and receive feedback.                   |
| `GET`    | `/sessions/live/:id/practice` | Yes | User/Admin | List completed levels available for practice. |
| `GET`    | `/sessions/live/:id/practice/:level` | Yes | User/Admin | Load saved questions without answer keys. |
| `POST`   | `/sessions/live/:id/practice/:level/submit` | Yes | User/Admin | Grade saved MCQs locally and return written self-review references. |

## Common errors

```json
{
  "message": "Topic not found",
  "error": "Not Found",
  "statusCode": 404
}
```

- `400 Bad Request`: validation failure or invalid Mongo ID.
- `401 Unauthorized`: missing/invalid JWT.
- `403 Forbidden`: non-admin calling admin route or invalid CSRF token.
- `404 Not Found`: referenced resource does not exist.
- `409 Conflict`: ChatGPT connection changed, is refreshing, or needs
  reconnection. Retry after a refresh completes; otherwise follow the message.
- `429 Too Many Requests`: rate limit exceeded.
- `502 Bad Gateway`: ChatGPT token exchange, renewal, catalog lookup, or
  inference failed.
- `503 Service Unavailable`: AI evaluation unavailable or invalid AI response.

---

## Auth endpoints

### `GET /auth/csrf`

Creates a CSRF token for browser clients.

Response `200`:

```json
{
  "csrf_token": "<csrf-token>"
}
```

Side effects:

- Sets a readable `csrf_token` cookie.

Use the returned token or cookie value as `X-CSRF-Token` on mutating requests.

### `POST /auth/register`

Requires `X-CSRF-Token`.

Request:

```json
{
  "username": "student123",
  "email": "student@example.com",
  "password": "Password123"
}
```

Response `201`:

```json
{
  "authenticated": true
}
```

Side effects:

- Creates the user.
- Creates a refresh session.
- Sets `access_token` and `refresh_token` HttpOnly cookies.

Validation:

- `username`: string, trimmed, length 3-32, letters/numbers/`_`/`.`/`-` only.
- `email`: valid email, trimmed, lowercased, max length 254.
- `password`: length 8-72, with at least one lowercase letter, uppercase
  letter, and number.

Important errors:

- `403 Invalid CSRF token`
- `409 Email already exists`
- `409 Username already exists`
- `429 Too Many Requests`

### `POST /auth/login`

Requires `X-CSRF-Token`.

Request with email:

```json
{
  "identifier": "student@example.com",
  "password": "Password123"
}
```

Request with username:

```json
{
  "identifier": "student123",
  "password": "Password123"
}
```

Response `201`:

```json
{
  "authenticated": true
}
```

Side effects:

- Creates a refresh session.
- Sets `access_token` and `refresh_token` HttpOnly cookies.

Important errors:

- `401 Unauthorized` for invalid credentials.
- `403 Invalid CSRF token`
- `429 Too Many Requests`

### `GET /auth/me`

Requires authentication.

Response `200`:

```json
{
  "email": "student@example.com",
  "username": "student123",
  "userId": "<user-id>",
  "role": "user"
}
```

### `POST /auth/refresh`

Requires `X-CSRF-Token` and a valid `refresh_token` cookie.

Response `201`:

```json
{
  "authenticated": true
}
```

Side effects:

- Validates the current refresh session.
- Rotates the refresh token.
- Sets new `access_token` and `refresh_token` cookies.

Important errors:

- `401 Unauthorized` for invalid, expired, or revoked refresh sessions.
- `403 Invalid CSRF token`

### `POST /auth/logout`

Requires `X-CSRF-Token`.

Response `201`: empty body.

Side effects:

- Revokes the current refresh session when a refresh cookie is present.
- Clears `access_token` and `refresh_token` cookies.

Important errors:

- `403 Invalid CSRF token`

---

## AI provider and connection endpoints

AI routing is per authenticated Synaptic account. A linked account uses its
ChatGPT subscription for live question generation and written-answer grading;
an unlinked account uses Together AI (`AI_MODEL`, default
`openai/gpt-oss-120b`). MCQ grading remains local.

The backend assigns the first visible model in the linked account's catalog
after authorization. There is no model-selection endpoint or required picker.
Session request bodies stay unchanged: do not send a provider, model, or
user ID. A failed ChatGPT request never silently falls back to Together.

### `GET /chatgpt`

Requires authentication. Reads only the current user's saved connection.
No request body or CSRF header required.

Response `200` when linked:

```json
{
  "linked": true,
  "model": "<assigned-model>"
}
```

When unlinked, the response is `{ "linked": false, "model": null }`.
Older connections can have `linked: true` and `model: null`; the model is
assigned automatically on the next AI request.

This checks stored status, not whether the credentials can currently perform
inference. Use `POST /ai/test` to verify the connection.

### `POST /chatgpt/link`

Requires authentication and `X-CSRF-Token`. No request body.
Available **only on the local API** with `CHATGPT_LOCAL_LINK=true`, request
hostname `127.0.0.1`, and a loopback socket address.

Response `201`:

```json
{
  "url": "https://auth.openai.com/api/accounts/authorize?..."
}
```

Open the returned URL in the same browser. The user signs in to ChatGPT and
approves plan access. OpenAI redirects to
`http://127.0.0.1:<PORT>/chatgpt/callback`. The local Synaptic login must
remain available to the callback. Use this same endpoint to reconnect.

The local and hosted APIs share `DB_URI`, `DB_NAME`, and
`CHATGPT_ENCRYPTION_KEY`; the hosted API can then use the connection for
the same Synaptic user. Tokens are encrypted server-side and never returned
to the frontend. See [local/hosted setup](chatgpt.md) for environment settings.

Important errors:

- `401 Unauthorized`: missing or expired Synaptic login.
- `403 Invalid CSRF token`.
- `404 Not Found`: local linking is disabled or the request is not loopback.
- `503 Service Unavailable`: invalid host ID or encryption configuration.

### `GET /chatgpt/callback`

Requires authentication and the same local-only checks as `/chatgpt/link`.
This is an OAuth redirect target, not an endpoint for the frontend to call
manually. It does not require a CSRF header; the pending OAuth state is
validated against the initiating Synaptic user.

Callback query parameters:

- `state`: required, must match the pending attempt (expires after 10 minutes).
- `code`: required on success.
- `client_id`: issued registration ID, required for initial registration;
  returning sign-in can omit it and reuse the saved ID.
- `error`: provider authorization failure; the attempt is rejected.

Response `204`: empty body. The encrypted connection and assigned model
are saved. The API does **not** redirect to the frontend or send a
cross-tab notification. Refresh `GET /chatgpt` after returning to settings.
Do not log, share, or persist authorization URLs or callback query strings.

Important errors:

- `400 Bad Request`: invalid, expired, or consumed state, denied plan
  access, invalid identity, or mismatched returning account.
- `401 Unauthorized`: local Synaptic session is missing or expired.
- `404 Not Found`: local linking guard rejected the request.
- `409 Conflict`: connection changed during sign-in or no model is available.
- `502 Bad Gateway`: provider code exchange, identity verification, or
  model catalog lookup failed.

### `DELETE /chatgpt`

Requires authentication and `X-CSRF-Token`. No request body.
Available on both local and hosted APIs.

Response `200`:

```json
{
  "revoked": true
}
```

Deletes the current user's stored connection and attempts to revoke the
renewable session at OpenAI. Future AI requests use Together AI.
`revoked: false` means revocation was not confirmed (or there was no stored
connection). The Synaptic connection is still removed. If necessary,
instruct the user to disconnect the app in ChatGPT settings.

### `POST /ai/test`

Requires authentication and `X-CSRF-Token`. No request body.
Available to normal users and admins on both local and hosted APIs.

Sends a small, real diagnostic prompt through the same provider route as
learning sessions. It consumes the current user's plan usage, or the
application's Together usage when the user is unlinked.

Response `200`:

```json
{
  "provider": "chatgpt",
  "model": "<assigned-model>",
  "thinkingEffort": "provider-default",
  "reply": "{\"reply\":\"I cannot observe my runtime configuration.\"}"
}
```

- `provider`: `chatgpt` or `together`, confirmed by backend routing.
- `model`: the model requested by the backend.
- `thinkingEffort`: always `provider-default`; no explicit effort setting
  is sent. It does not claim to expose the provider's internal setting.
- `reply`: raw completion text, normally a JSON string containing `reply`.
  Treat model-generated claims about its identity as unverified.

The UI can offer **Test AI connection**, show a loading state, then display
the result or API error. See [test endpoint integration](inference-test.md).

Important errors:

- `401 Unauthorized` or `403 Invalid CSRF token`.
- `409 Conflict`: connection is updating, requires reconnection, or the
  assigned model is unavailable.
- `502 Bad Gateway`: ChatGPT failed to complete inference (including plan
  limits) or credentials could not be renewed.
- `503 Service Unavailable`: Together is not configured or its response
  has no completion text.

---

## AI log endpoints

### `GET /ai/logs?page=1&limit=20`

Admin only. Returns AI completion logs, sorted newest first. Linked live
questions are populated when available.

Query parameters:

- `page`: optional positive integer; defaults to `1`.
- `limit`: optional integer from `1` through `100`; defaults to `20`.

Response `200`:

```json
{
  "items": [
    {
      "id": "<ai-log-id>",
      "operation": "question-generation",
      "aiModel": "<ai-model>",
      "prompt": "Generate an MCQ about paging.",
      "output": "{\"id\":\"memory-management-l0-q1\",...}",
      "liveQuestion": {
        "id": "<live-question-id>",
        "question": {
          "id": "memory-management-l0-q1",
          "type": "mcq",
          "prompt": "What does paging divide virtual memory into?",
          "options": [],
          "correctOptionId": "memory-management-l0-q1-o1",
          "targetConcepts": ["paging"],
          "feedback": {
            "correct": "Correct.",
            "incorrect": "Review paging."
          },
          "rubrics": {
            "keyPoints": ["Pages"],
            "misconceptions": []
          }
        },
        "level": 0,
        "questionNumber": 1,
        "status": "pending"
      },
      "createdAt": "2026-06-21T00:00:00.000Z"
    }
  ],
  "total": 1,
  "page": 1,
  "limit": 20
}
```

`liveQuestion` is `null` when the completion has no linked persisted live
question. When present, its `status` is one of `pending`, `rejected`, `passed`,
or `failed`.

Important errors:

- `400 Bad Request` for an invalid `page` or `limit`.
- `401 Unauthorized`
- `403 Forbidden` for non-admin users.

---

## Category endpoints

### `POST /categories/category/create`

Admin only.

Request:

```json
{
  "title": "Computer Science Concepts",
  "slug": "cs-concepts",
  "description": "Core theories and fundamental CS principles.",
  "icon": "cs-concepts"
}
```

Response `201`:

```json
{
  "id": "<category-id>",
  "title": "Computer Science Concepts",
  "slug": "cs-concepts",
  "description": "Core theories and fundamental CS principles.",
  "icon": "cs-concepts"
}
```

### `GET /categories/categories`

Response `200`:

```json
[
  {
    "id": "<category-id>",
    "title": "Computer Science Concepts",
    "slug": "cs-concepts",
    "description": "Core theories and fundamental CS principles.",
    "icon": "cs-concepts"
  }
]
```

### `GET /categories/:id`

Response `200`: same shape as one category above.

### `DELETE /categories/:id`

Admin only. Requires `X-CSRF-Token`.

Response `204`: empty body.

Important errors:

- `404 Category not found`

---

## Topic endpoints

### `POST /topics/create`

Admin only.

Request:

```json
{
  "title": "Memory Management",
  "slug": "memory-management",
  "description": "Understanding stack, heap, and garbage collection.",
  "icon": "memory-management",
  "tags": ["systems", "runtime"],
  "category": "<category-id>"
}
```

Response `201`:

```json
{
  "id": "<topic-id>",
  "title": "Memory Management",
  "slug": "memory-management",
  "description": "Understanding stack, heap, and garbage collection.",
  "icon": "memory-management",
  "tags": ["systems", "runtime"],
  "category": {
    "id": "<category-id>",
    "title": "Computer Science Concepts",
    "slug": "cs-concepts",
    "description": "Core theories and fundamental CS principles.",
    "icon": "cs-concepts"
  }
}
```

### `GET /topics`

Response `200`: array of topic response DTOs.

### `GET /topics/:id`

Response `200`: one topic response DTO.

### `DELETE /topics/:id`

Admin only. Requires `X-CSRF-Token`.

Response `204`: empty body.

Important errors:

- `404 Topic not found`

---

## Question set endpoints

Question sets are the rendered quiz payloads. They belong to a topic and a
level. Multiple sets may exist for the same topic/level.

### Question shape

```ts
{
  id: string;
  type: 'mcq' | 'written';
  prompt: string;
  options: Array<{ id: string; text: string }>;
  correctOptionId?: string;
  targetConcepts: string[];
  feedback: { correct: string; incorrect: string };
  rubrics: { keyPoints: string[]; misconceptions: string[] };
}
```

For MCQ answers, submit the selected option `id` as the answer.

### Question set response shape

```ts
{
  id: string;
  topic: string | Topic;
  setType: 'regular' | 'live';
  level: number;
  questions: Question[];
  createdAt?: string;
  updatedAt?: string;
}
```

### `POST /questions/create`

Admin only. Body is an array of `CreateQuestionSetDto`. To create a single
question set, send an array with one item.

Request:

```json
[
  {
    "topic": "<topic-id>",
    "setType": "regular",
    "level": 0,
    "questions": [
      {
        "id": "q1",
        "type": "mcq",
        "prompt": "Which memory area stores function call frames?",
        "options": [
          { "id": "a", "text": "Heap" },
          { "id": "b", "text": "Stack" }
        ],
        "correctOptionId": "b",
        "targetConcepts": ["stack-memory"],
        "feedback": {
          "correct": "Correct. The stack stores call frames.",
          "incorrect": "Review stack vs heap memory."
        },
        "rubrics": {
          "keyPoints": ["Stack stores function call frames"],
          "misconceptions": ["Heap stores call frames"]
        }
      }
    ]
  }
]
```

Response `201`: array of question set responses.

### `PATCH /questions/update`

Admin only. Requires `X-CSRF-Token`. Body is an array of
`BulkUpdateQuestionSetDto`. Each item must include `id` and may include any
partial question set fields supported by `PATCH /questions/:id`.

Request:

```json
[
  {
    "id": "<question-set-id>",
    "topic": "<topic-id>",
    "setType": "regular",
    "level": 1
  }
]
```

Response `200`: array of updated question set responses.

Important errors:

- `404 Question set not found`

### `PATCH /questions/:id`

Admin only. Body supports partial question set fields.

Response `200`: updated question set response.

### `DELETE /questions/:id`

Admin only. Requires `X-CSRF-Token`.

Response `204`: empty body.

Important errors:

- `404 Question set not found`

### `GET /questions/topic/:slug?populateTopic=true`

Returns question sets for a topic slug.

- `populateTopic=true`: topic is populated.
- Any other value or omitted: topic is the topic ID string.

Response `200`: array of question set responses.

### `GET /questions/:id?populateTopic=true`

Returns one question set by ID.

- default behavior populates topic.
- `populateTopic=false` returns topic as an ID string.

Response `200`: question set response.

---

## Session endpoints

### `POST /sessions/start`

Starts a learning session for the authenticated user and returns the created
session ID plus a level `0` question set for the selected topic.

Request:

```json
{
  "topicId": "<topic-id>"
}
```

Response `201`:

```json
{
  "sessionId": "<session-id>",
  "questionSet": {
    "id": "<question-set-id>",
    "topic": "<topic-id>",
    "setType": "regular",
    "level": 0,
    "questions": []
  }
}
```

Side effects:

- Creates a `Session` with `currentLevel: 0` and `status: "active"`.

### `GET /sessions/in-progress`

Returns active sessions for the authenticated user, sorted by most recently
updated first.

Response `200`:

```json
[
  {
    "id": "<session-id>",
    "student": "<user-id>",
    "topic": {
      "id": "<topic-id>",
      "title": "Memory Management",
      "slug": "memory-management",
      "description": "Understanding stack, heap, and garbage collection.",
      "icon": "memory-management",
      "tags": ["systems", "runtime"],
      "category": "<category-id>"
    },
    "currentLevel": 3,
    "status": "active",
    "overallEvaluation": {
      "summary": "Completed through level 10 with 0.9 average score.",
      "strengths": ["stack-memory"],
      "weaknesses": [],
      "recommendations": []
    },
    "startedAt": "2026-06-21T00:00:00.000Z",
    "createdAt": "2026-06-21T00:00:00.000Z",
    "updatedAt": "2026-06-21T00:00:00.000Z"
  }
]
```

Use the returned `id` as `sessionId` for `/sessions/continue` and
`/sessions/submit-answer`.

### `DELETE /sessions/:id`

Deletes an in-progress or completed learning session owned by the authenticated
user. Requires `X-CSRF-Token`.

Response `204`: empty body.

Important errors:

- `404 Session not found`

### `POST /sessions/continue`

Returns a question set for the session's current level.

Request:

```json
{
  "sessionId": "<session-id>"
}
```

Response `201`: question set response.

Important errors:

- `404 Session not found`
- `404 Question set not found`

### `POST /sessions/submit-answer`

Submits answers for a question set. MCQ answers are evaluated locally. Written
answers are batched and evaluated by AI in one request.

Request:

```json
{
  "sessionId": "<session-id>",
  "questionSetId": "<question-set-id>",
  "answers": [
    {
      "questionId": "q1",
      "answer": "b"
    },
    {
      "questionId": "q2",
      "answer": "The stack stores function call frames and local variables."
    }
  ]
}
```

Validation:

- `sessionId`: required Mongo ObjectId.
- `questionSetId`: required Mongo ObjectId.
- `answers`: required non-empty array.
- `answers[].questionId`: required non-empty string.
- `answers[].answer`: required non-empty string.

Response `201`:

```json
{
  "attempt": {
    "id": "<set-attempt-id>",
    "user": "<user-id>",
    "session": "<session-id>",
    "topic": "<topic-id>",
    "questionSet": "<question-set-id>",
    "level": 0,
    "answers": [
      {
        "id": "ans-q1",
        "questionId": "q1",
        "questionPrompt": "Where are function call frames stored?",
        "questionType": "mcq",
        "answer": "b",
        "answerText": "Stack",
        "correctAnswer": "b",
        "correctAnswerText": "Stack",
        "score": 1,
        "feedback": "Correct. The stack stores call frames.",
        "targetConcepts": ["stack-memory"],
        "strengths": ["stack-memory"],
        "weaknesses": [],
        "evaluatedBy": "system"
      },
      {
        "id": "ans-q2",
        "questionId": "q2",
        "questionPrompt": "Explain what the stack stores.",
        "questionType": "written",
        "answer": "The stack stores function call frames and local variables.",
        "correctAnswer": "Stack stores function call frames; Stack stores local variables",
        "score": 0.9,
        "feedback": "Good explanation of stack usage.",
        "targetConcepts": ["stack-memory"],
        "strengths": ["stack-memory"],
        "weaknesses": [],
        "evaluatedBy": "ai"
      }
    ],
    "setScore": 1,
    "passed": true,
    "strengths": ["stack-memory"],
    "weaknesses": [],
    "submittedAt": "2026-06-21T00:00:00.000Z",
    "evaluatedAt": "2026-06-21T00:00:00.000Z",
    "createdAt": "2026-06-21T00:00:00.000Z",
    "updatedAt": "2026-06-21T00:00:00.000Z"
  },
  "nextQuestionSet": {
    "id": "<next-question-set-id>",
    "topic": "<topic-id>",
    "setType": "regular",
    "level": 1,
    "questions": []
  }
}
```

`nextQuestionSet` is `null` when:

- the student does not pass, or
- no question set exists for `submittedQuestionSet.level + 1`.

If the student passes any submitted set, the API tries to return the next set
for the same session topic. If the submitted set is also the session's current
level, the session `currentLevel` is incremented.

Progress/evaluation rules:

- Passing threshold is `setScore >= 0.8`.
- Scores are rounded to 1 decimal place.
- Passing a set whose level equals `session.currentLevel` increments
  `currentLevel` by `1`.
- When the completed level is divisible by `10`, a `SessionEvaluation` is
  created:
  - level `10` creates range `0-10`.
  - level `20` creates range `11-20`.
  - level `30` creates range `21-30`.
- `session.overallEvaluation` is updated from all session evaluations.

Important errors:

- `400 Question not found in question set`
- `401 Unauthorized`
- `404 Session not found`
- `404 Question set not found`
- `503 AI is not configured`
- `503 AI response was empty`
- `503 AI response was invalid`
- `503 AI response was incomplete`

### Live session endpoints

Live sessions are standalone persisted sessions. They do not reuse regular
`Session` records, and generated questions are persisted as live-question
records linked to the live session. A live set still contains exactly three
accepted questions, but the API returns only one pending generated question at
a time.

Live question composition by level:

- levels `0-10`: three MCQ questions.
- levels `11-20`: two MCQ questions and one written question.
- levels `21-30`: one MCQ question and two written questions.
- levels `31+`: three written questions.

#### `POST /sessions/live/start`

Starts a live learning session for the authenticated user and returns the first
pending generated question for level `0`.

Request:

```json
{
  "topicId": "<topic-id>"
}
```

Response `201`:

```json
{
  "sessionId": "<live-session-id>",
  "questionId": "<live-question-id>",
  "question": {
    "id": "memory-management-l0-q1",
    "type": "mcq",
    "prompt": "What does paging divide virtual memory into?",
    "options": [
      {
        "id": "memory-management-l0-q1-o1",
        "text": "Pages"
      },
      {
        "id": "memory-management-l0-q1-o2",
        "text": "Threads"
      },
      {
        "id": "memory-management-l0-q1-o3",
        "text": "Registers"
      }
    ],
    "correctOptionId": "memory-management-l0-q1-o1",
    "targetConcepts": ["paging"],
    "feedback": {
      "correct": "Correct. Paging divides memory into pages.",
      "incorrect": "Review how paging structures virtual memory."
    },
    "rubrics": {
      "keyPoints": ["Pages", "Fixed-size blocks"],
      "misconceptions": ["Paging uses CPU registers as memory blocks"]
    }
  }
}
```

Side effects:

- Creates a persisted live session with `currentLevel: 0`.
- Creates one persisted pending live question linked to the live session.

Important errors:

- `404 Topic not found`
- `503 AI is not configured`
- `503 AI response was invalid`

#### `GET /sessions/live/in-progress`

Returns active live sessions for the authenticated user, sorted by most
recently updated first.

Response `200`:

```json
[
  {
    "id": "<live-session-id>",
    "student": "<user-id>",
    "topic": {
      "id": "<topic-id>",
      "title": "Memory Management",
      "slug": "memory-management",
      "description": "Understanding stack, heap, and garbage collection.",
      "icon": "memory-management",
      "tags": ["systems", "runtime"],
      "category": "<category-id>"
    },
    "currentLevel": 3,
    "status": "active",
    "overallEvaluation": {
      "summary": "Completed through level 10 with 0.9 average score.",
      "strengths": ["stack-memory"],
      "weaknesses": [],
      "recommendations": []
    },
    "startedAt": "2026-06-21T00:00:00.000Z",
    "createdAt": "2026-06-21T00:00:00.000Z",
    "updatedAt": "2026-06-21T00:00:00.000Z"
  }
]
```

Use the returned `id` as `sessionId` for `/sessions/live/continue`,
`/sessions/live/reject`, and `/sessions/live/submit-answer`.

#### `DELETE /sessions/live/:id`

Deletes a live learning session owned by the authenticated user. Requires
`X-CSRF-Token`.

Response `204`: empty body.

Important errors:

- `404 Live session not found`

#### `POST /sessions/live/continue`

Returns the current pending generated question for an active live session. If a
failed question exists, the API returns it for retry or rejection instead of
generating another question. When there is no pending or failed question and the
current level has fewer than three accepted questions, the API generates and
persists the next required question.

Request:

```json
{
  "sessionId": "<live-session-id>"
}
```

Response `201`: same shape as `/sessions/live/start`.

Important errors:

- `400 Live session already has three questions`
- `404 Live session not found`
- `404 Topic not found`
- `503 AI is not configured`
- `503 AI response was invalid`

#### `POST /sessions/live/reject`

Rejects a pending generated live question with a reason. The rejected pending
question is deleted, and a replacement pending question is generated for the
same live session level and question number.

Request:

```json
{
  "sessionId": "<live-session-id>",
  "questionId": "<live-question-id>",
  "reason": "The question was ambiguous."
}
```

Response `201`: same shape as `/sessions/live/start`.

Important errors:

- `404 Live session not found`
- `404 Live question not found`
- `404 Topic not found`
- `503 AI is not configured`
- `503 AI response was invalid`

#### `POST /sessions/live/submit-answer`

Submits one answer for the current pending generated live question. MCQ answers
are evaluated locally, and written answers use the same AI evaluation path as
regular sessions.

Request:

```json
{
  "sessionId": "<live-session-id>",
  "questionId": "<live-question-id>",
  "answer": "memory-management-l0-q1-o1"
}
```

Response `201` for an incomplete live set:

```json
{
  "answers": [
    {
      "id": "ans-memory-management-l0-q1",
      "questionId": "memory-management-l0-q1",
      "questionPrompt": "What does paging divide memory into?",
      "questionType": "mcq",
      "answer": "memory-management-l0-q1-o1",
      "answerText": "Pages",
      "correctAnswer": "memory-management-l0-q1-o1",
      "correctAnswerText": "Pages",
      "score": 1,
      "feedback": "Correct. Paging divides memory into pages.",
      "targetConcepts": ["paging"],
      "strengths": ["paging"],
      "weaknesses": [],
      "evaluatedBy": "system"
    }
  ],
  "nextQuestion": {
    "sessionId": "<live-session-id>",
    "questionId": "<next-live-question-id>",
    "question": {
      "id": "memory-management-l0-q2",
      "type": "mcq",
      "prompt": "What maps virtual pages to physical frames?",
      "options": [
        {
          "id": "memory-management-l0-q2-o1",
          "text": "Page table"
        },
        {
          "id": "memory-management-l0-q2-o2",
          "text": "Call stack"
        },
        {
          "id": "memory-management-l0-q2-o3",
          "text": "Instruction register"
        }
      ],
      "correctOptionId": "memory-management-l0-q2-o1",
      "targetConcepts": ["page-table"],
      "feedback": {
        "correct": "Correct.",
        "incorrect": "Review page tables."
      },
      "rubrics": {
        "keyPoints": ["Page table"],
        "misconceptions": ["The stack maps pages to frames"]
      }
    }
  }
}
```

If the evaluated answer is wrong before the live set is complete, the response
contains the failed answer and `nextQuestion` is `null`. The API does not
generate another question until the failed question is retried successfully or
rejected.

Completed-set behavior:

- After three answered live questions, the generated set is saved to
  `questionSets` with `setType: "live"` for regular session reuse.
- The API creates a `SetAttempt` with the same scoring, pass/fail, strengths,
  weaknesses, and periodic evaluation rules as regular sessions.
- If the completed live set fails, `answers` contains all three evaluated
  answers and `nextQuestion` is `null`.
- After a failed completed live set, `/sessions/live/continue` returns the
  first failed live question so the student can retry or reject it.
- If the completed live set passes below level `100`, `answers` contains all
  three evaluated answers and `nextQuestion` contains the first generated
  question for the next level.
- If level `100` passes, the live session is marked completed and
  `nextQuestion` is `null`.

Important errors:

- `400 Live session already has three questions`
- `400 Question not found in question set`
- `404 Live session not found`
- `404 Live question not found`
- `404 Topic not found`
- `503 AI is not configured`
- `503 AI response was invalid`
- `503 AI response was incomplete`

---

## Live session practice endpoints

Practice is separate from live progression. The user can choose **any**
completed level from their own live session: at active level `10`, levels
`0–9` are eligible. A passed saved attempt is required; current and future
levels are unavailable. A fully completed session includes its final level.

Practice never generates questions or calls AI. It does not create attempts,
save new answers, overwrite original scores, or advance the live session.
The client chooses the next level; do not call `/sessions/live/continue`
for practice navigation.

All three endpoints require authentication and verify session ownership.
They return `Cache-Control: no-store`. IDs are Mongo ObjectIds and `level`
is an integer. Only the submission endpoint requires `X-CSRF-Token`.

### `GET /sessions/live/:id/practice`

Lists levels with passed attempts, sorted ascending. No request body.

Response `200`:

```json
{
  "sessionId": "<live-session-id>",
  "levels": [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
}
```

The list can be empty. This does not list sessions; use
`/sessions/live/in-progress` to find active live session IDs.

### `GET /sessions/live/:id/practice/:level`

Loads the latest passed attempt's saved live question set for the requested
level, not a topic-wide or another user's set. No request body.

Response `200`:

```json
{
  "sessionId": "<live-session-id>",
  "level": 7,
  "questions": [
    {
      "id": "q1",
      "type": "mcq",
      "prompt": "Which memory area stores function call frames?",
      "options": [
        { "id": "a", "text": "Stack" },
        { "id": "b", "text": "Heap" }
      ],
      "targetConcepts": ["stack-memory"]
    }
  ]
}
```

Written questions have `type: "written"` and may omit `options`.
Correct answers, feedback, rubrics, and original submissions are not exposed.

### `POST /sessions/live/:id/practice/:level/submit`

Requires `X-CSRF-Token`. Submit every question exactly once. Use saved
option IDs for MCQs and free text for written answers.

Request:

```json
{
  "answers": [
    { "questionId": "q1", "answer": "a" }
  ]
}
```

Response `200`:

```json
{
  "sessionId": "<live-session-id>",
  "level": 7,
  "mcqScore": 1,
  "answers": [
    {
      "questionId": "q1",
      "answer": "a",
      "reviewMode": "graded",
      "score": 1,
      "correctAnswer": "a",
      "correctAnswerText": "Stack",
      "feedback": "Correct. The stack stores call frames.",
      "referenceFeedback": null
    }
  ]
}
```

- MCQs receive `score: 1` or `0` and the saved correct/incorrect feedback.
- Written answers receive `reviewMode: "self-review"`, `score: null`,
  `feedback: null`, and `correctAnswerText: null`. `correctAnswer` and
  `referenceFeedback` come from the original passed attempt. That feedback
  refers to the original answer, **not** the new practice answer.
- `mcqScore` is the average MCQ score from `0` to `1`, or `null` when the
  level contains only written questions. It is not a live progression score.
- Results follow the saved question order, regardless of submission order.
- There is no automatic advancement or persisted practice progress.

After submission, the UI can offer **Repeat**, **Choose level**, or **Next**.
For **Next**, load the next available level from the list endpoint. At the
last available level, hide or disable **Next**. The user never needs to start
at level `0`.

Important errors for practice:

- `400 Bad Request`: invalid ID/integer, malformed body, missing/duplicate/
  unknown questions, or an MCQ answer that is not a saved option ID.
- `401 Unauthorized`: missing or invalid login.
- `403 Invalid CSRF token`: submission without a matching token.
- `404 Live session not found`: session is missing or belongs to another user.
- `404 Completed level not found`: active/future level or no passed attempt.
- `404 Saved question set not found`: referenced practice material was deleted.
- `404 Saved written reference not found` / `Saved MCQ answer not found`:
  persisted reference material is incomplete. No AI fallback is attempted.

---

## Data model reference

### Session

```ts
{
  id: string;
  student: string;
  topic: string;
  currentLevel: number;
  status: string;
  overallEvaluation?: {
    summary: string;
    strengths: string[];
    weaknesses: string[];
    recommendations: string[];
  };
  startedAt?: string;
  finishedAt?: string;
  createdAt: string;
  updatedAt: string;
}
```

### SetAttempt

```ts
{
  id: string;
  user: string;
  session: string;
  topic: string;
  questionSet: string;
  level: number;
  answers: Answer[];
  setScore: number;
  passed: boolean;
  strengths: string[];
  weaknesses: string[];
  aiSummary?: string;
  submittedAt: string;
  evaluatedAt: string;
  createdAt: string;
  updatedAt: string;
}
```

### Answer

For MCQ answers, `answer` and `correctAnswer` are option IDs, while
`answerText` and `correctAnswerText` contain the option labels for display.

```ts
{
  id: string;
  questionId: string;
  questionPrompt: string;
  questionType: 'mcq' | 'written';
  answer: string;
  answerText?: string;
  correctAnswer: string;
  correctAnswerText?: string;
  score: number;
  feedback: string;
  targetConcepts: string[];
  strengths: string[];
  weaknesses: string[];
  evaluatedBy: 'system' | 'ai';
}
```

### SessionEvaluation

```ts
{
  id: string;
  student: string;
  session: string;
  topic: string;
  fromLevel: number;
  toLevel: number;
  overallScore: number;
  summary: string;
  strengths: string[];
  weaknesses: string[];
  recommendations: string[];
  attemptIds: string[];
  createdAt: string;
  updatedAt: string;
}
```

## Suggested frontend flow

1. Configure HTTP requests with credentials enabled, e.g. Angular
   `withCredentials: true`.
2. Call `GET /auth/csrf` and store the returned `csrf_token` in memory.
3. Send `X-CSRF-Token: <csrf_token>` on all mutating requests.
4. Register or login. The API sets auth cookies automatically.
5. Call `GET /auth/me` to load the current authenticated user.
6. If `GET /auth/me` returns `401`, call `POST /auth/refresh` with the CSRF
   header, then retry `GET /auth/me`.
7. Fetch topics with `GET /topics`.
8. Start a session with `POST /sessions/start` and store `sessionId`.
9. Render the returned `questionSet`.
10. Submit answers with `POST /sessions/submit-answer` using `sessionId`.
11. Show `attempt.answers` feedback.
12. If `nextQuestionSet` is not `null`, render it next.
13. If the user comes back later, call `GET /sessions/in-progress` to list
    active sessions, then call `POST /sessions/continue` with the chosen session
    ID to fetch its current-level question set.

## Endpoint coverage summary

- Implemented endpoints documented: 41 (counted by HTTP method and path).
- Includes per-user ChatGPT status, local linking/callback, unlinking, and
  the authenticated AI inference test.
- Includes owned live-session practice level listing, question loading, and
  inference-free answer submission.
