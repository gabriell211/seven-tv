"""Generate a real QR for an explicitly configured HTTPS subscription site.
Install the qrcode Python package in a build environment before running.
The SVG is public and contains only the subscription URL, not any credentials.
"""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

def subscription_url(raw):
    parsed = urlsplit(raw)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
        or parsed.query or parsed.fragment or parsed.path not in ("", "/")
        or parsed.port not in (None, 443) or parsed.hostname.endswith((".invalid", ".example", ".localhost"))
        or parsed.hostname in ("localhost", "example.com", "example.org", "example.net")):
        raise ValueError("Configure the real Seven TV HTTPS site origin")
    return raw.rstrip("/") + "/assinar.html"

if __name__ == "__main__":
    import qrcode
    import qrcode.image.svg
    url = subscription_url(os.environ.get("SEVEN_TV_SITE_URL", ""))
    destination = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("apps/web/subscription-qr.svg")
    destination.parent.mkdir(parents=True, exist_ok=True)
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=4, box_size=8)
    qr.add_data(url)
    qr.make(fit=True)
    qr.make_image(image_factory=qrcode.image.svg.SvgPathImage).save(destination)
    print("Subscription QR generated:", destination)
