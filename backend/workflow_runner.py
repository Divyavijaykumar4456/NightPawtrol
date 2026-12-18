"""Runs the project's Step Functions definition locally.

Supports only what case_workflow.asl.json uses: Task, waitForTaskToken with a timeout,
Choice, Pass, Succeed and Catch. It is a stand-in for AWS Step Functions, not the service.
"""
import json
import re
import threading
import time
import uuid

WAIT_RESOURCE = "arn:aws:states:::lambda:invoke.waitForTaskToken"


class StateError(Exception):
    def __init__(self, name, cause):
        super().__init__(f"{name}: {cause}")
        self.name, self.cause = name, cause


def read_path(data, path):
    for part in path.lstrip("$").strip(".").split("."):
        if part:
            data = data[part]
    return data


def fill_parameters(template, data, context):
    if isinstance(template, dict):
        out = {}
        for key, value in template.items():
            if key.endswith(".$"):
                out[key[:-2]] = read_path(context, value[1:]) if value.startswith("$$") else read_path(data, value)
            else:
                out[key] = fill_parameters(value, data, context)
        return out
    return template


class WorkflowRunner:
    def __init__(self, definition_text, substitutions, invoke):
        """substitutions maps ${Name} to a function name or number. invoke(name, payload) runs a Lambda handler."""
        text = re.sub(r"\$\{(\w+)\}", lambda m: str(substitutions[m.group(1)]), definition_text)
        self.definition = json.loads(text)
        self.invoke = invoke
        self.lock = threading.Lock()
        self.tokens = {}
        self.executions = {}

    # The two Step Functions client calls the Lambda functions make.
    def start_execution(self, stateMachineArn, name, input):
        with self.lock:
            if name in self.executions:
                raise RuntimeError("ExecutionAlreadyExists")
            self.executions[name] = {"name": name, "status": "RUNNING", "started": time.time(), "steps": []}
        threading.Thread(target=self._run, args=(name, json.loads(input)), daemon=True).start()
        return {"executionArn": f"local:{name}"}

    def send_task_success(self, taskToken, output):
        with self.lock:
            waiting = self.tokens.pop(taskToken, None)
        if waiting is None:
            raise RuntimeError("TaskTimedOut: the token is no longer valid")
        waiting["output"] = json.loads(output)
        waiting["event"].set()
        return {}

    def _task(self, state, data):
        if state["Resource"] != WAIT_RESOURCE:
            payload = fill_parameters(state["Parameters"], data, {}) if "Parameters" in state else data
            return self._call(state["Resource"], payload)
        token = uuid.uuid4().hex
        waiting = {"event": threading.Event(), "output": None}
        with self.lock:
            self.tokens[token] = waiting
        deadline = time.monotonic() + float(state["TimeoutSeconds"])
        params = fill_parameters(state["Parameters"], data, {"Task": {"Token": token}})
        self._call(params["FunctionName"], params["Payload"])
        if not waiting["event"].wait(max(0.0, deadline - time.monotonic())):
            with self.lock:
                timed_out = self.tokens.pop(token, None) is not None
            if timed_out:
                raise StateError("States.Timeout", "no patrol accepted in time")
            waiting["event"].wait()  # accepted at the last moment
        return waiting["output"]

    def _call(self, function, payload):
        try:
            return self.invoke(function, payload)
        except Exception as exc:
            raise StateError(type(exc).__name__, str(exc))

    @staticmethod
    def _choose(state, data):
        for rule in state["Choices"]:
            value = read_path(data, rule["Variable"])
            if "StringEquals" in rule and value == rule["StringEquals"]:
                return rule["Next"]
            if "IsNull" in rule and (value is None) == rule["IsNull"]:
                return rule["Next"]
        return state["Default"]

    def _run(self, name, data):
        execution = self.executions[name]
        current = self.definition["StartAt"]
        try:
            while current:
                state = self.definition["States"][current]
                step = {"state": current, "type": state["Type"], "status": "RUNNING", "started": time.time()}
                execution["steps"].append(step)
                following = state.get("Next")
                try:
                    if state["Type"] == "Task":
                        result = self._task(state, data)
                        if "ResultPath" in state:
                            data = {**data, state["ResultPath"][2:]: result}
                        else:
                            data = result
                    elif state["Type"] == "Choice":
                        following = self._choose(state, data)
                    elif state["Type"] not in ("Pass", "Succeed"):
                        raise ValueError(f"unsupported state type {state['Type']}")
                    step["status"] = "SUCCEEDED"
                except StateError as exc:
                    step["status"] = "TIMED_OUT" if exc.name == "States.Timeout" else "FAILED"
                    catch = next((c for c in state.get("Catch", [])
                                  if exc.name in c["ErrorEquals"] or "States.ALL" in c["ErrorEquals"]), None)
                    if catch is None:
                        raise
                    data = {**data, catch["ResultPath"][2:]: {"Error": exc.name, "Cause": exc.cause}}
                    following = catch["Next"]
                finally:
                    step["ended"] = time.time()
                current = following
            execution["status"] = "SUCCEEDED"
        except Exception as exc:
            execution["status"] = "FAILED"
            print(f"workflow {name} failed: {exc}", flush=True)
        execution["ended"] = time.time()
