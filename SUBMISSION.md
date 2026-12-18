# Submission draft

Draft only. Statements marked [CHECK] must be confirmed on the live AWS deployment before you submit.

## Writeup

**Problem.** On cold nights, people notice street animals in trouble but often do not know who to call. Volunteers have no shared way to see reports, decide who is closest, or notice that nobody responded.

**What we built.** Street Animal Night Patrol is a dispatch system. Anyone can send a photo, a pin and a note without an account. The report is triaged, matched to the best available patrol and tracked until it is closed. If no patrol accepts in time, the search widens once and then the case goes to a coordinator.

**Where AWS fits.** Deployed and checked in the Mumbai Region.
- **AWS Step Functions** runs each case. It waits for a patrol to accept using a task token, and escalates on timeout.
- [CHECK: not yet working live, account quota is 0] **Amazon Bedrock (Nova Lite)** reads the photo and note and returns structured triage. Strict validation, safety rules and a fallback sit around it. AI never chooses the patrol.
- **AWS Lambda and Amazon API Gateway** run the API and each workflow step.
- **Amazon DynamoDB** stores cases, patrols, events and settings. **Amazon S3** holds photos privately, with a 7-day expiry for reported photos.
- **Amazon Cognito** signs in patrols and coordinators.
- **Amazon EventBridge Scheduler** checks the weather forecast hourly and moves the simulated patrols.
- **Amazon SNS and Amazon CloudWatch** handle alerts and the workflow failure alarm.
- **AWS SAM** deploys everything from one template.

**Limits.** Patrols, their movement and the seeded cases are simulated and labelled in the app. Guidance is first aid, not veterinary care. We have not run this with real rescue teams.

**AI tools used.** Freebuff and Claude Code. The demo photos are AI-generated illustrations.

**Credits.** OpenStreetMap contributors, Leaflet, Open-Meteo, React, Vite, AWS Amplify library.

## Video script (target 2:45, limit 3:00)

| Time | Show | Say |
|---|---|---|
| 0:00-0:20 | Title, then the report page | On a cold night, many people see an animal in trouble, but few know who to call. Night Patrol sends that report to the nearest volunteer who can help. |
| 0:20-0:50 | Send a photo, pin and note | No account is needed. Amazon Bedrock reads the photo and note, and fixed safety rules check its answer. |
| 0:50-1:20 | Patrol accepts, then En route, On scene, Resolved | The system picks a patrol by distance, availability and kit. The reporter sees each update. |
| 1:20-2:00 | Step Functions execution graph for an unaccepted case | This is the key part. Step Functions waits for a patrol. If nobody accepts, it widens the search, then alerts the coordinator. We shortened the wait to 90 seconds for this demo. |
| 2:00-2:20 | Coordinator page, then Simulate cold night | EventBridge checks the forecast every hour. Here we simulate a cold night. |
| 2:20-2:35 | DynamoDB case item and the Lambda list | The whole system is serverless and deploys from one SAM template. |
| 2:35-2:45 | Report page | The patrols you saw are simulated. The dispatch system is real, and the next step is a trial with a local rescue group. |

Before recording, sign in as coordinator and press **Load seed data (Simulated)**. Without patrols, every report escalates.

Keep passwords and the account ID off screen.

## If AWS is still blocked: backup recording

Run `start-local.cmd` and record the same flow. Change these parts so every statement is true:

- Show http://127.0.0.1:8787/executions instead of the Step Functions console, and skip the DynamoDB and Lambda shots.
- Say: "This is running on our computer with simulated AWS services, because our new AWS account was not activated in time. It is the same Lambda code and Step Functions definition that our SAM template deploys."
- Say that Bedrock triage is built but not shown, and that the reports here use the rule-based fallback.
- Show `sam validate --lint` and `sam build` passing, so the video shows an AWS open-source tool in use.
- In the writeup, describe the AWS services as the design, not as a live deployment.

## Before you submit

- [ ] Every team member is 18+, a university student in India and has verified AWS Builder Center student enrollment
- [ ] The repository is public and opens in a signed-out browser
- [ ] The video is on YouTube (public or unlisted), under 3 minutes, and opens in a signed-out browser
- [ ] The video shows AWS in use
- [ ] The README has a source for winter animal exposure
- [ ] One submission for the team, before midnight IST at the deadline
