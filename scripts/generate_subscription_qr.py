"""Generate the public Seven TV subscription contact QR (no credentials)."""
import sys
from pathlib import Path

SUBSCRIPTION_URL = "https://wa.me/5548984339063?text=Ol%C3%A1%21%20Quero%20assinar%20o%20Seven%20TV."

if __name__ == "__main__":
    import qrcode
    import qrcode.image.svg
    destination = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("apps/web/subscription-qr.svg")
    destination.parent.mkdir(parents=True, exist_ok=True)
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=4, box_size=8)
    qr.add_data(SUBSCRIPTION_URL)
    qr.make(fit=True)
    qr.make_image(image_factory=qrcode.image.svg.SvgPathImage).save(destination)
