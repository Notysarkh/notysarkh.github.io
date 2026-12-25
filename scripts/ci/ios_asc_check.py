#!/usr/bin/env python3
"""Checks, before any Mac starts, that the individual App Store Connect key works and can see the app record.

One read-only request: GET /v1/apps filtered by bundle ID. Needs pyjwt and cryptography.
Environment: IOS_ASC_KEY_ID, IOS_ASC_KEY_P8 (the .p8 text as downloaded), IOS_BUNDLE_ID.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import jwt

API = "https://api.appstoreconnect.apple.com/v1/apps"


def fail(message):
    sys.exit(f"::error::{message}")


def token(key_id, p8, now=None):
    now = int(now or time.time())
    # An individual key has no issuer: the subject is the literal word "user".
    payload = {"sub": "user", "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1"}
    return jwt.encode(payload, p8, algorithm="ES256", headers={"kid": key_id, "typ": "JWT"})


def check(key_id, p8, bundle_id, urlopen=urllib.request.urlopen):
    query = urllib.parse.urlencode({"filter[bundleId]": bundle_id, "fields[apps]": "bundleId,name"})
    request = urllib.request.Request(f"{API}?{query}", headers={"Authorization": f"Bearer {token(key_id, p8)}"})
    try:
        with urlopen(request, timeout=30) as response:
            apps = json.load(response).get("data", [])
    except urllib.error.HTTPError as error:
        if error.code == 401:
            fail("App Store Connect refused the key (401): wrong key ID, revoked key, or not an individual key")
        if error.code == 403:
            fail("the key is valid but may not read apps (403): check the user's role")
        fail(f"App Store Connect answered {error.code}")
    names = [a["attributes"]["name"] for a in apps if a["attributes"]["bundleId"] == bundle_id]
    if not names:
        fail(f"no app record for {bundle_id} is visible to this key: the record must exist and the user must have access to it")
    return names[0]


if __name__ == "__main__":
    values = [os.environ.get(k, "").strip() for k in ("IOS_ASC_KEY_ID", "IOS_ASC_KEY_P8", "IOS_BUNDLE_ID")]
    if not all(values):
        fail("IOS_ASC_KEY_ID, IOS_ASC_KEY_P8 and IOS_BUNDLE_ID are all required")
    print(f"ok: the key sees the app record '{check(*values)}'")
