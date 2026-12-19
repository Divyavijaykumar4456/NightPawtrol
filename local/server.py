"""Local backup backend: the real Lambda handlers on simulated AWS storage.

Routes, tables and settings come from template.yaml, and cases run through the real workflow
definition. Nothing here calls your AWS account. Listens on 127.0.0.1 only.

    python local/server.py
"""
import html
import importlib.util
import json
import os
import re
import sys
import threading
import time
import traceback
from email.parser import BytesParser
from email.policy import default as email_policy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, quote, unquote, urlsplit

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get("LOCAL_PORT", "8787"))
BASE_URL = f"http://127.0.0.1:{PORT}"
REGION = "ap-southeast-2"
BUCKET = "night-patrol-local-photos"
BUCKET_URL = f"https://{BUCKET}.s3.{REGION}.amazonaws.com/"
WEB_ORIGINS = ("http://127.0.0.1:5173", "http://localhost:5173")
# Stand-in for Cognito. These names only work on this local server.
LOCAL_USERS = {**{f"patrol-{n}": "patrol" for n in range(1, 5)}, "coordinator": "coordinator"}
MAX_BODY = 6 * 1024 * 1024


# ---------- template.yaml ----------
class TemplateLoader(yaml.SafeLoader):
    pass


def _tag(loader, suffix, node):
    if isinstance(node, yaml.ScalarNode):
        value = loader.construct_scalar(node)
    elif isinstance(node, yaml.SequenceNode):
        value = loader.construct_sequence(node, deep=True)
    else:
        value = loader.construct_mapping(node, deep=True)
    return {"Fn": suffix, "value": value}


TemplateLoader.add_multi_constructor("!", _tag)
with open(os.path.join(ROOT, "template.yaml"), encoding="utf-8") as fh:
    TEMPLATE = yaml.load(fh, Loader=TemplateLoader)
PARAMS = {k: str(v.get("Default", "")) for k, v in TEMPLATE["Parameters"].items()}
if os.environ.get("LOCAL_ESCALATION_SECONDS"):
    PARAMS["EscalationTimeoutSeconds"] = os.environ["LOCAL_ESCALATION_SECONDS"]
PARAMS["WebAppUrl"] = WEB_ORIGINS[0]
RESOURCES = TEMPLATE["Resources"]


def resolve(value):
    if isinstance(value, dict) and "Fn" in value:
        raw = value["value"]
        if value["Fn"] == "Sub":
            return re.sub(r"\$\{(\w+)\}", lambda m: PARAMS[m.group(1)], raw)
        if value["Fn"] == "Ref":
            if raw in PARAMS:
                return PARAMS[raw]
            if raw == "PhotosBucket":
                return BUCKET
            if raw == "AlertTopic":
                return f"arn:aws:sns:{REGION}:123456789012:night-patrol-local"
            return resolve(RESOURCES[raw]["Properties"]["TableName"])
        raise ValueError(f"unsupported template function {value['Fn']}")
    return str(value)


# ---------- simulated AWS ----------
os.environ.update({k: resolve(v) for k, v in
                   TEMPLATE["Globals"]["Function"]["Environment"]["Variables"].items()})
os.environ.update(AWS_REGION=REGION, AWS_DEFAULT_REGION=REGION, AWS_ACCESS_KEY_ID="local",
                  AWS_SECRET_ACCESS_KEY="local", STATE_MACHINE_ARN="local")
os.environ.pop("AWS_PROFILE", None)

import boto3  # noqa: E402
from moto import mock_aws  # noqa: E402

mock_aws().start()
for _resource in RESOURCES.values():
    if _resource["Type"] == "AWS::DynamoDB::Table":
        _props = dict(_resource["Properties"], TableName=resolve(_resource["Properties"]["TableName"]))
        _props.pop("TimeToLiveSpecification", None)
        boto3.client("dynamodb").create_table(**_props)
boto3.client("s3").create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
boto3.client("sns").create_topic(Name="night-patrol-local")

# ---------- Lambda handlers ----------
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(ROOT, "backend", "common", "python"))
HANDLERS, ROUTES = {}, []
for _name, _resource in RESOURCES.items():
    if _resource["Type"] != "AWS::Serverless::Function":
        continue
    _dir = os.path.join(ROOT, *_resource["Properties"]["CodeUri"].strip("/").split("/"))
    sys.path.insert(0, _dir)
    _spec = importlib.util.spec_from_file_location(f"lambda_{_name}", os.path.join(_dir, "app.py"))
    _module = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(_module)
    sys.path.remove(_dir)
    HANDLERS[_name] = _module.handler
    for _event in (_resource["Properties"].get("Events") or {}).values():
        if _event["Type"] == "HttpApi":
            _p = _event["Properties"]
            ROUTES.append((_p["Method"], re.compile("^" + re.sub(r"\{(\w+)\}", r"(?P<\1>[^/]+)", _p["Path"]) + "$"),
                           f"{_p['Method']} {_p['Path']}", _name, "Auth" in _p))


def invoke(name, payload):
    return HANDLERS[name](payload, None)


# ---------- workflow ----------
from workflow_runner import WorkflowRunner  # noqa: E402

_machine = RESOURCES["CaseWorkflow"]["Properties"]
_subs = {k: (v["value"].split(".")[0] if v["Fn"] == "GetAtt" else resolve(v))
         for k, v in _machine["DefinitionSubstitutions"].items()}
with open(os.path.join(ROOT, *_machine["DefinitionUri"].split("/")), encoding="utf-8") as fh:
    RUNNER = WorkflowRunner(fh.read(), _subs, invoke)
_real_client = boto3.client
boto3.client = lambda service, *a, **k: RUNNER if service == "stepfunctions" else _real_client(service, *a, **k)


def every(seconds, function):
    while True:
        try:
            invoke(function, {})
        except Exception as exc:
            print(f"scheduled {function} failed: {exc}", flush=True)
        time.sleep(seconds)


def executions_page():
    colors = {"SUCCEEDED": "#15803d", "RUNNING": "#1d4ed8", "TIMED_OUT": "#b45309", "FAILED": "#b91c1c"}
    blocks = []
    for ex in sorted(list(RUNNER.executions.values()), key=lambda e: -e["started"]):
        rows = "".join(
            f"<li><b style='color:{colors[s['status']]}'>{s['status'].replace('_', ' ').title()}</b> "
            f"{html.escape(s['state'])} <small>{s.get('ended', time.time()) - s['started']:.1f}s</small></li>"
            for s in list(ex["steps"]))
        blocks.append(f"<section><h2>{html.escape(ex['name'])} - {ex['status'].title()}</h2><ol>{rows}</ol></section>")
    return ("<!doctype html><html lang='en'><meta charset='utf-8'><meta http-equiv='refresh' content='2'>"
            "<title>Local case workflow</title><style>body{font:16px system-ui;max-width:760px;margin:24px auto;"
            "padding:0 16px}section{border:1px solid #cbd5e1;border-radius:8px;padding:4px 20px;margin:16px 0}"
            "h2{font-size:18px}li{margin:6px 0}</style><h1>Case workflow runs</h1>"
            "<p>Local runner using the project's Step Functions definition. This is not the AWS console.</p>"
            + ("".join(blocks) or "<p>No cases yet. Send a report first.</p>") + "</html>")


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, body=b"", content_type="application/json", headers=None):
        body = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(status)
        origin = self.headers.get("Origin")
        if origin in WEB_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Headers", "content-type, authorization")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        for key, value in {"Content-Type": content_type, "Content-Length": str(len(body)), **(headers or {})}.items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def error(self, status, message):
        self.reply(status, json.dumps({"error": message}))

    def do_OPTIONS(self):
        self.reply(204)

    def do_GET(self):
        self.route("GET")

    def do_POST(self):
        self.route("POST")

    def log_message(self, fmt, *args):
        pass

    def upload(self, raw):
        """Stand-in for the S3 pre-signed POST."""
        head = f"Content-Type: {self.headers.get('Content-Type', '')}\r\n\r\n".encode("latin-1")
        form = {}
        for part in BytesParser(policy=email_policy).parsebytes(head + raw).iter_parts():
            form[part.get_param("name", header="content-disposition")] = part.get_payload(decode=True)
        key = (form.get("key") or b"").decode("utf-8")
        photo = form.get("file") or b""
        if not re.fullmatch(r"photos/\d{8}/[0-9a-f]{32}\.(jpg|png|webp)", key) or not 1 <= len(photo) <= 5 * 1024 * 1024:
            return self.error(400, "Upload rejected.")
        boto3.client("s3").put_object(Bucket=BUCKET, Key=key, Body=photo,
                                      ContentType=(form.get("Content-Type") or b"image/jpeg").decode("latin-1"))
        self.reply(204)

    def photo(self, key):
        try:
            obj = boto3.client("s3").get_object(Bucket=BUCKET, Key=key)
        except Exception:
            return self.error(404, "Not found.")
        self.reply(200, obj["Body"].read(), obj["ContentType"])

    def route(self, method):
        try:
            url = urlsplit(self.path)
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_BODY:
                self.close_connection = True
                return self.error(413, "Request is too large.")
            raw = self.rfile.read(length) if length else b""
            if method == "GET" and url.path == "/executions":
                return self.reply(200, executions_page(), "text/html; charset=utf-8")
            if method == "POST" and url.path == "/_upload":
                return self.upload(raw)
            if method == "GET" and url.path.startswith("/_photo/"):
                return self.photo(unquote(url.path[len("/_photo/"):]))
            for route_method, pattern, key, function, needs_auth in ROUTES:
                match = pattern.match(url.path) if route_method == method else None
                if match:
                    return self.call(function, key, match.groupdict(), url, raw, needs_auth)
            self.error(404, "Not found.")
        except Exception:
            traceback.print_exc()
            self.error(500, "Internal error. See the local server window.")

    def call(self, function, key, path_params, url, raw, needs_auth):
        context = {"http": {"method": self.command, "sourceIp": self.client_address[0]}}
        if needs_auth:
            user = (self.headers.get("Authorization") or "").removeprefix("Bearer local:")
            if user not in LOCAL_USERS:
                return self.error(401, "Sign in first.")
            context["authorizer"] = {"jwt": {"claims": {
                "cognito:username": user, "cognito:groups": f"[{LOCAL_USERS[user]}]"}}}
        result = invoke(function, {
            "routeKey": key, "rawPath": url.path, "headers": {}, "requestContext": context,
            "pathParameters": {k: unquote(v) for k, v in path_params.items()},
            "queryStringParameters": dict(parse_qsl(url.query)), "body": raw.decode("utf-8") or None,
        })
        body = json.loads(result["body"])
        if body.get("uploadUrl"):
            body["uploadUrl"] = f"{BASE_URL}/_upload"
        for case in body.get("cases") if isinstance(body.get("cases"), list) else []:
            if (case.get("photoUrl") or "").startswith(BUCKET_URL):
                case["photoUrl"] = f"{BASE_URL}/_photo/" + quote(
                    unquote(urlsplit(case["photoUrl"]).path.lstrip("/")))
        self.reply(result["statusCode"], json.dumps(body), headers={
            k: v for k, v in result["headers"].items() if k.lower() in ("cache-control", "retry-after")})


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=every, args=(3600, "ColdNightFunction"), daemon=True).start()
    threading.Thread(target=every, args=(60, "SimulateMoveFunction"), daemon=True).start()
    print(f"Local backend (simulated AWS) on {BASE_URL}\nWorkflow runs: {BASE_URL}/executions\nPress Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
