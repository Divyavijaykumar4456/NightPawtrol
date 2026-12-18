"""S3 client that signs URLs for the bucket's own region (the global endpoint redirects new buckets)."""
import os

import boto3
from botocore.config import Config

_s3 = None


def s3():
    global _s3
    if _s3 is None:
        _s3 = boto3.client(
            "s3",
            region_name=os.environ.get("AWS_REGION"),
            config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
        )
    return _s3
