"""SNS alert publishing. Message attributes let email subscriptions filter alert types."""
import os

import boto3

_sns = None


def publish_alert(alert_type, subject, message, patrol_id=None):
    global _sns
    if _sns is None:
        _sns = boto3.client("sns")
    attrs = {"alertType": {"DataType": "String", "StringValue": alert_type}}
    if patrol_id:
        attrs["patrolId"] = {"DataType": "String", "StringValue": str(patrol_id)}
    safe_subject = "".join(ch for ch in str(subject) if 32 <= ord(ch) < 127)[:100]
    _sns.publish(
        TopicArn=os.environ["ALERT_TOPIC_ARN"],
        Subject=safe_subject or "Night Patrol alert",
        Message=message,
        MessageAttributes=attrs,
    )
