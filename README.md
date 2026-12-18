# Street Animal Night Patrol

Dispatch for animal rescue on cold nights. Pedestrians are the eyes. A volunteer night patrol is the hands.

A reporter opens a link, takes a photo, drops a pin and adds an optional note. Amazon Bedrock triages the report, strict validation and deterministic rules adjust it, and deterministic scoring assigns the best available patrol. An AWS Step Functions workflow waits for acceptance, then escalates: it widens the search radius once and then alerts the coordinator. An EventBridge schedule opens a cold-night activation when the forecast minimum is below a configurable threshold.

Built for AWS Winter Hacks 2026 (WeMakeDevs).

## What is in the repository

```
template.yaml                  One AWS SAM template: API, workflow, AI, data, files, alerts, schedule, auth, alarm
backend/
  common/python/np_common/     Shared Lambda layer code (config, geo, triage rules, dispatch, escalation, DB)
  functions/
    upload_url/                POST /upload-url (anonymous, throttled) pre-signed S3 upload
    create_case/               POST /cases (anonymous, throttled) creates case and starts the workflow
    public_api/                GET /config/public, GET /cases/{id}/status (rounded location only)
    triage/                    Step Functions Triage task: Bedrock Converse on photo + note, retry, fallback
    validate_triage/           Step Functions ValidateTriage task: strict schema + rule layer + save
    dispatch/                  Step Functions Dispatch task: deterministic scoring and assignment
    notify_wait/               Saves task token, SNS patrol alert
    escalate/                  Step Functions EscalateWider task: widen radius once, re-score
    notify_coordinator/        Alerts coordinator, marks ESCALATED
    patrol_cases/              Patrol queue, accept, status updates, patrols map data (Cognito protected)
    admin/                     Coordinator actions: cold-night switch, seed, simulate, morning summary
    cold_night/                Hourly schedule: Open-Meteo forecast minimum, Settings flag, roster alert
    simulate_move/             Schedule: moves simulated patrols toward their assigned case
  workflow/                    Step Functions definition (case_workflow.asl.json)
  tests/                       Unit tests for triage, dispatch, escalation, duplicates, cold-night activation
frontend/                      React + Vite + TypeScript web app (Amplify Hosting ready)
scripts/create_demo_users.py   Creates patrol-1..patrol-4 and coordinator Cognito users
```

## Architecture

```
Reporter phone (anonymous)                Patrol / Coordinator (Cognito sign-in)
        |                                              |
        v                                              v
  Amplify Hosting (React, Vite, TypeScript) + Leaflet / OpenStreetMap
        |                         |                                |
        v                         v                                v
  API Gateway HTTP API  -->  Lambda functions  -->  DynamoDB (Cases, Patrols, CaseEvents, Settings)
        |                         |                 S3 (photos, pre-signed upload, 7-day expiry)
        |                         |                 SNS (patrol, coordinator, roster email alerts)
        |                         v
        |                Step Functions case workflow (Standard)
        |                Triage -> ValidateTriage -> Dispatch -> NotifyAndWait (task token, timeout)
        |                     |                                       |-- accepted --> Accepted
        |                     |-- Bedrock error --> FallbackTriage     |-- timeout --> EscalateWider
        |                     |-- FALSE_REPORT --> Closed              |                |
        |                                                              v                v
        |                                                     NotifyAndWaitWide -> NotifyCoordinator -> Closed
        |
        +-- EventBridge Scheduler: hourly cold_night (Open-Meteo -> Settings.activeTonight -> SNS roster alert)
        +-- EventBridge Scheduler: every minute simulate_move (simulated patrols only)
        +-- CloudWatch alarm on state machine ExecutionsFailed -> SNS
```

## Security, privacy and safety choices

- Reporter routes (`POST /upload-url`, `POST /cases`, `GET /cases/{id}/status`, `GET /config/public`) are anonymous. They are throttled at the HTTP API stage and by a per-client DynamoDB counter with a TTL (`rateLimitPerMinute`, default 20 per minute).
- Patrol and coordinator routes use a Cognito JWT authorizer. The handlers also check the Cognito groups `patrol` and `coordinator`.
- S3 is private. Uploads use a pre-signed POST with allowed content types (JPEG, PNG, WebP) and a 5 MB limit. The `photos/` prefix expires after 7 days.
- Public status shows rounded coordinates (2 decimal places) only. Exact pins are returned only to the patrol assigned to the case after acceptance. Task tokens and notes are not exposed.
- Duplicate clustering: a new case within `duplicateRadiusMeters` (200 m) and `duplicateWindowMinutes` (20 min) of a recent open case is linked with `duplicateOf`.
- Patrols can mark a case `UNSAFE` or `FALSE_REPORT`.
- Every AI triage output is validated strictly (`isAnimal`, `species`, `conditionTags`, `urgency`, `needsKit`, `firstAidNote`, `confidence`). The model is retried once, then a conservative rule-based fallback is used (urgency 3, `triageSource=fallback`, visible "unverified" tag). The rule layer raises urgency to at least 4 for `newborn`, `injured` or `soaked`.
- The AI never decides dispatch. Scoring is deterministic: `0.5 * proximity + 0.25 * availability + 0.25 * kit match`, with haversine distance, configurable weights, eligibility checks (on shift, available, within radius, kit covers needs) and an ETA labelled as an estimate.
- The Bedrock prompt gives first-aid and warmth guidance only, forbids drug names and doses, advises a vet beyond basics, warns about aggressive or severely injured animals, and mentions bite and rabies precautions. The reporter note is passed as untrusted JSON data, never as instructions.
- IAM roles are scoped per function. No wildcard actions. Bedrock permission is limited to foundation models and inference profiles.

## Configuration

Thresholds, weights, timeouts and the model ID are not hard-coded in logic:

- SAM template parameters: `BedrockModelId` (default `amazon.nova-lite-v1:0`), `EscalationTimeoutSeconds` (default 90, shortened for the demo), `SearchRadiusKm` (3), `WidenFactor` (2), `PatrolSpeedKmh` (25), `ColdThresholdC` (2), `Zone`, `ZoneLat`, `ZoneLon`, `PatrolAlertEmail`, `CoordinatorEmail`, `WebAppUrl`.
- Environment variables from the template: `WEIGHTS`, `RATE_LIMIT_PER_MINUTE`, `MAX_ACTIVE_CASES`, `ESCALATION_TIMEOUT_SECONDS`, with matching defaults in `np_common/config.py`.
- Settings table overrides (read at runtime): `activeTonight`, `coldThresholdC`, `searchRadiusKm`, `widenFactor`, `weights`, `bedrockModelId` and others. The coordinator switch writes `activeTonight`; the hourly weather Lambda writes `activeTonight` and `lastColdCheck`. A coordinator choice holds for `coldNightOverrideHours` (default 12) so the hourly check does not undo it.
- The state machine `TimeoutSeconds` uses the `EscalationTimeoutSeconds` template parameter (default 90 seconds). State it is shortened for the demo in the video. The cold threshold is a configurable default, not a validated safety figure.

Note: `EscalationTimeoutSeconds` must match between the state machine and the `ESCALATION_TIMEOUT_SECONDS` environment variable (the template wires both from the same parameter).

## Simulated data

Everything simulated is labelled **Simulated** in the interface:

- Seeded patrols, seeded cases and their photos are simulated demo records (`simulated: true`).
- Seed triage results are pre-written simulation fixtures, not live Bedrock calls. Live reports call Bedrock.
- Simulated patrol movement (scheduled every minute and the coordinator button) is labelled Simulated. Patrol positions are not live GPS.
- The morning summary says when simulated cases are included and uses only stored numbers.
- Local preview without AWS runs in **local simulated demo mode** (yellow strip) and labels all records Simulated. Triage there is simple rules, not Bedrock.
- Never present seeded data as real rescues. The demo photos in `backend/functions/admin/demo_photos/` and `frontend/public/demo/` are AI-generated illustrations created for this demo.

## 1. Run locally (no AWS needed)

Requirements: Node.js 18+.

```
cd frontend
npm install
npm run dev
```

Open http://127.0.0.1:5173.

- Report page: `/` (phone-first). On desktop, allow or deny location, then tap the map or drag the pin.
- Patrol dashboard: `/patrol` -> "Continue as Patrol Team 1 (local demo)".
- Coordinator: `/coordinator` (after sign-in as coordinator). Use **Load seed data (Simulated)** to fill the queue and map.
- The local demo uses escalation timeout 20 seconds so escalation is easy to see.

Local tests:

```
python -m unittest discover -s backend/tests -p "test_*.py" -v
```

### Run the real backend locally (simulated AWS)

On Windows with Python 3.12 and Node.js 18+, double-click `start-local.cmd`, then open http://127.0.0.1:5173.

- `local/server.py` runs the same Lambda handlers as the AWS deployment. It reads the routes, tables and settings from `template.yaml`.
- `local/workflow_runner.py` runs `case_workflow.asl.json`, including the task-token wait, timeout and escalation. See each run at http://127.0.0.1:8787/executions.
- DynamoDB, S3 and SNS are simulated in memory with moto. Data is lost when the server stops, and no emails are sent.
- Bedrock is not available, so triage uses the rule-based fallback and shows "unverified". Sign-in uses demo roles instead of Cognito.
- It is a development stand-in and does not use an AWS account. To shorten the wait, set `LOCAL_ESCALATION_SECONDS` before starting.

## 2. Deploy to AWS

Requirements: AWS CLI v2, AWS SAM CLI, Python 3.12, Node.js 18+, an AWS account with Bedrock model access enabled for your chosen model in your region.

1. Enable Bedrock model access in the Bedrock console (for example `amazon.nova-lite-v1:0`). This and confirming SNS email subscriptions are the only manual console steps.
2. Build and deploy:

```
sam build
sam deploy --guided
```

Useful answers: stack name `night-patrol`, region (for example `ap-southeast-2`; new AWS accounts may only allow their home region), allow IAM role creation `Y`, `BedrockModelId` `amazon.nova-lite-v1:0` (in `ap-south-1` use `apac.amazon.nova-lite-v1:0`), `EscalationTimeoutSeconds` `90`, `PatrolAlertEmail` and `CoordinatorEmail` (optional, for demo emails), `WebAppUrl` (your Amplify URL or localhost for the first deploy).

3. Confirm the SNS email subscriptions in the inbox for each address you gave.
4. Create demo users:

```
python scripts/create_demo_users.py --stack night-patrol --region ap-southeast-2
```

The script needs boto3: `pip install "boto3[crt]"` (the `crt` extra is needed for `aws login` credentials). This creates `patrol-1`..`patrol-4` in group `patrol` and `coordinator` in group `coordinator`, and prints their passwords once.

5. Configure the frontend. Copy the stack outputs into `frontend/.env`:

```
VITE_API_URL=https://<api-id>.execute-api.<region>.amazonaws.com
VITE_COGNITO_REGION=<region>
VITE_COGNITO_USER_POOL_ID=<UserPoolId>
VITE_COGNITO_CLIENT_ID=<UserPoolClientId>
```

6. Run `npm run dev` in `frontend/` (or build and host with AWS Amplify Hosting using `frontend/amplify.yml`). Redeploy with `sam deploy` after copying the Amplify URL into `WebAppUrl` so alert emails link to the hosted app.

7. First use: sign in as `coordinator` at `/coordinator`, press **Load seed data (Simulated)**, then test:
   - Report a live case on `/` with a photo and note. Watch triage, dispatch and the patrol alert.
   - Sign in as `patrol-1` on `/patrol` and accept. The reporter status page updates every 3 seconds.
   - Move through En route, On scene, Resolved with an outcome.
   - For escalation: report a case, do not accept it, wait for `EscalationTimeoutSeconds`, confirm the radius widens and the case becomes ESCALATED, and the coordinator email arrives.

## 3. Demo beats

- Normal case: report with photo and note -> triage -> patrol alerted -> accept -> en route -> on scene -> resolved.
- Urgent newborn: note with "newborn" or "soaked" -> rule layer raises urgency to at least 4; kit suggests heat pack, milk replacer, carrier.
- Escalation: leave a case unaccepted -> timeout -> EscalateWider (radius x2) -> timeout -> NotifyCoordinator (ESCALATED + SNS email).
- Cold-night activation: coordinator "Simulate cold night" (or wait for the hourly EventBridge schedule / Open-Meteo check) -> banner on the public report page -> roster SNS alert.
- AWS console shots for the video: Step Functions execution history, DynamoDB Cases item, EventBridge Scheduler schedules, CloudWatch alarm.

## Third-party libraries and tools used

Runtime and build libraries:

- Python 3.12 standard library, boto3/botocore (provided by the AWS Lambda Python runtime)
- React 18, React DOM, React Router 6
- moto and PyYAML (local backup backend only)
- Vite 5, TypeScript 5, @vitejs/plugin-react
- aws-amplify 6 (Cognito sign-in)
- Leaflet 1.9 (BSD-2-Clause) with OpenStreetMap tiles (© OpenStreetMap contributors, ODbL; check the OSM tile usage policy for your demo traffic)
- AWS SAM, AWS Lambda, API Gateway HTTP API, Step Functions, DynamoDB, S3, SNS, EventBridge (Scheduler), Cognito, Bedrock (Converse API), Amplify Hosting
- Open-Meteo public weather API (forecast daily minimum temperature; verify its terms and coverage for your zone)

AI tools and generated assets:

- Freebuff AI coding assistant (used to build this MVP)
- Claude Code (used to review, fix and test the project)
- Demo photos in `backend/functions/admin/demo_photos/` and `frontend/public/demo/` are AI-generated illustrations, not photos of real rescues.

## Validation notes and limits

- Triage was tested in code on its validation, rule layer, retry and fallback behaviour (see `backend/tests/test_triage.py`). A labelled photo set with agreement numbers (exact and within one urgency level, sample size stated) has **not** been collected yet. Do that before the video, or report only what you tested.
- Dispatch correctness, escalation policy and transition rules have unit tests (`test_dispatch.py`, `test_escalation.py`).
- You can claim behaviour on your test set and in the simulation only. Do not claim real rescue outcomes or veterinary-grade triage.
- The winter animal-exposure evidence source must be verified and added by the team before submission (brief section 3 and section 17).
- The escalation timeout default is shortened for the demo. Say this in the video.
- The SAM template passes `sam validate --lint` and `sam build`. The backend handlers were run end to end against a simulated AWS (moto). It was deployed to `ap-south-1` on 18 December 2026, where reporting, photo upload, assignment, acceptance, resolution, timeout escalation, cold-night mode and the morning summary were checked. Bedrock photo triage has not been verified live, because the new account's Bedrock quota was 0; reports used the rule-based fallback.

## Cut order if time is short

Morning summary, polish items, map ETA, claim-based fallback, cold-night weather fetch (keep the manual switch). Never cut the state machine with escalation, triage validation or the Simulated labels.
