#!/usr/bin/env python3
"""Checks the distribution certificate and the provisioning profiles held in the environment, and unpacks them.

Runs on Linux (preflight) and on macOS (build).
This repository is public and so are its logs: the account holder's name (written in the certificate) is masked, and only
dates and bundle IDs are printed.
Environment: IOS_TEAM_ID, IOS_DIST_CERT_P12_BASE64, IOS_DIST_CERT_PASSWORD,
IOS_PROFILES_BASE64 (one base64 profile per line: the app first, then one per extension).
Usage: ios_signing.py <output dir>
Writes dist.p12, <UUID>.mobileprovision for each profile, and profiles.json ({bundle id: profile name}).
"""
import base64
import datetime
import json
import os
import plistlib
import subprocess
import sys
from pathlib import Path

SOON = datetime.timedelta(days=7)


def fail(message):
    sys.exit(f"::error::{message}")


def openssl(*args, data=None, check=True):
    done = subprocess.run(["openssl", *args], input=data, capture_output=True)
    if check and done.returncode != 0:
        fail(f"openssl {args[0]} failed: {done.stderr.decode(errors='replace').strip().splitlines()[-1:]}")
    return done


def mask_owner(pem):
    """Asks GitHub to replace the certificate owner's name by *** in every later line of the job's log."""
    lines = openssl("x509", "-noout", "-subject", "-nameopt", "sep_multiline,utf8", data=pem).stdout.decode()
    fields = dict(line.strip().split("=", 1) for line in lines.splitlines()[1:] if "=" in line)
    common = fields.get("CN", "")
    owner = common.split(": ", 1)[-1].rsplit(" (", 1)[0]
    for value in {common, owner, fields.get("O", ""), fields.get("OU", ""), fields.get("UID", "")}:
        if len(value) > 3:
            print(f"::add-mask::{value}", flush=True)
    return common


def certificate(p12):
    """The certificate inside the .p12, as DER. Older .p12 files need -legacy on OpenSSL 3; LibreSSL has no such flag."""
    base = ["pkcs12", "-in", str(p12), "-nokeys", "-clcerts", "-passin", "env:IOS_DIST_CERT_PASSWORD"]
    pem = openssl(*base, "-legacy", check=False)
    if pem.returncode != 0:
        pem = openssl(*base, check=False)
    if pem.returncode != 0 or b"BEGIN CERTIFICATE" not in pem.stdout:
        fail("the .p12 does not open or holds no certificate with a private key: wrong password, or exported without the key")
    legacy = ["-legacy"] if "-legacy" in pem.args else []
    key = openssl(*base[:3], "-nocerts", "-nodes", "-passin", "env:IOS_DIST_CERT_PASSWORD", *legacy, check=False)
    if b"PRIVATE KEY" not in key.stdout:
        fail("the .p12 holds the certificate without its private key: it cannot sign")
    if "Distribution" not in mask_owner(pem.stdout):
        fail("the certificate is not an Apple Distribution certificate")
    if openssl("x509", "-noout", "-checkend", str(int(SOON.total_seconds())), data=pem.stdout, check=False).returncode != 0:
        fail("the certificate has expired or expires within 7 days: ask for a new one")
    print("certificate: " + openssl("x509", "-noout", "-enddate", data=pem.stdout).stdout.decode().strip())
    return openssl("x509", "-outform", "der", data=pem.stdout).stdout


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    env = {k: os.environ.get(k, "") for k in ("IOS_TEAM_ID", "IOS_DIST_CERT_P12_BASE64", "IOS_DIST_CERT_PASSWORD", "IOS_PROFILES_BASE64")}
    for key, value in env.items():
        if not value.strip():
            fail(f"missing secret {key}")
    team = env["IOS_TEAM_ID"].strip()

    p12 = out / "dist.p12"
    p12.write_bytes(base64.b64decode(env["IOS_DIST_CERT_P12_BASE64"]))
    p12.chmod(0o600)
    der = certificate(p12)

    names = {}
    for line in env["IOS_PROFILES_BASE64"].split():
        raw = base64.b64decode(line)
        plist = openssl("smime", "-inform", "der", "-verify", "-noverify", data=raw, check=False).stdout
        if not plist:
            fail("a profile does not decode: IOS_PROFILES_BASE64 holds one base64 .mobileprovision per line")
        profile = plistlib.loads(plist)
        name, entitlements = profile["Name"], profile.get("Entitlements", {})
        app_id = entitlements.get("application-identifier", "")
        bundle = app_id.split(".", 1)[1] if "." in app_id else ""
        print(f"profile for {bundle}, expires {profile['ExpirationDate']:%Y-%m-%d}")
        if team not in profile.get("TeamIdentifier", []):
            fail(f"the profile for {bundle or 'an unknown app'} belongs to another team")
        if not bundle or "*" in bundle:
            fail(f"the profile for {bundle or 'an unknown app'} is not for one explicit bundle ID")
        if "ProvisionedDevices" in profile or profile.get("ProvisionsAllDevices") or entitlements.get("get-task-allow"):
            fail(f"the profile for {bundle or 'an unknown app'} is a development, ad hoc or enterprise profile: an App Store profile is needed")
        if profile["ExpirationDate"] < datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None) + SOON:
            fail(f"the profile for {bundle or 'an unknown app'} has expired or expires within 7 days: ask for a new one")
        if der not in profile.get("DeveloperCertificates", []):
            fail(f"the profile for {bundle or 'an unknown app'} was not made for this certificate: it must be regenerated with it selected")
        (out / f"{profile['UUID']}.mobileprovision").write_bytes(raw)
        names[bundle] = name

    (out / "profiles.json").write_text(json.dumps(names))
    print(f"ok: {len(names)} profile(s)")


if __name__ == "__main__":
    main()
