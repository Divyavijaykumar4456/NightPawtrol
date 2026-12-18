"""Create demo Cognito users (patrol-1..patrol-4 in group 'patrol', coordinator in group 'coordinator').

Usage:
    python scripts/create_demo_users.py --stack night-patrol --region ap-southeast-2
    python scripts/create_demo_users.py --stack night-patrol --region ap-southeast-2 --password 'YourDemoPass1'

Passwords are generated randomly when --password is not given and printed once.
Requires AWS credentials and AWS CLI v2 or boto3 installed.
"""
import argparse
import secrets
import string
import sys

try:
    import boto3
except ImportError:
    sys.exit("boto3 is required: pip install boto3")


def random_password(length=16):
    alphabet = string.ascii_letters + string.digits
    while True:
        pwd = "".join(secrets.choice(alphabet) for _ in range(length))
        if (any(c.islower() for c in pwd) and any(c.isupper() for c in pwd)
                and any(c.isdigit() for c in pwd)):
            return pwd


def stack_outputs(cfn, stack_name):
    resp = cfn.describe_stacks(StackName=stack_name)
    outputs = resp["Stacks"][0].get("Outputs", [])
    return {o["OutputKey"]: o["OutputValue"] for o in outputs}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--stack", default="night-patrol", help="CloudFormation/SAM stack name")
    parser.add_argument("--region", default=None, help="AWS region of the stack")
    parser.add_argument("--password", default=None, help="Password for all demo users (min 10 chars, upper, lower, number)")
    args = parser.parse_args()

    session = boto3.Session(region_name=args.region)
    cfn = session.client("cloudformation")
    cog = session.client("cognito-idp")
    outputs = stack_outputs(cfn, args.stack)
    pool_id = outputs.get("UserPoolId")
    if not pool_id:
        sys.exit(f"UserPoolId output not found in stack {args.stack}")

    users = [("patrol-1", "patrol"), ("patrol-2", "patrol"), ("patrol-3", "patrol"),
             ("patrol-4", "patrol"), ("coordinator", "coordinator")]
    created = []
    for username, group in users:
        password = args.password or random_password()
        try:
            cog.admin_create_user(
                UserPoolId=pool_id,
                Username=username,
                MessageAction="SUPPRESS",
            )
            action = "created"
        except cog.exceptions.UsernameExistsException:
            action = "exists"
        cog.admin_set_user_password(UserPoolId=pool_id, Username=username, Password=password, Permanent=True)
        cog.admin_add_user_to_group(UserPoolId=pool_id, Username=username, GroupName=group)
        created.append((username, group, password, action))

    print(f"User pool: {pool_id}")
    for username, group, password, action in created:
        shown = args.password if args.password else password
        print(f"  {username} ({group}) [{action}] password: {shown}")
    print("\nStore these passwords safely. They are not saved in the repository.")


if __name__ == "__main__":
    main()
