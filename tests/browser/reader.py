"""Run against npm run preview -- --host 127.0.0.1 --port 4173 --strictPort.
Use an external Python Playwright environment and python tests/browser/reader.py.
Set CHROME_BIN for a specific Chrome executable. All profiles and PDFs are disposable.
"""
import os
import zlib
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:4173/reader"


def fixture(width=10, height=10, mask=None):
    """Two pages. A black image fills page one. No third-party PDF generator."""
    def stream(dictionary, data):
        packed = zlib.compress(data)
        return (f"<< {dictionary} /Filter /FlateDecode /Length {len(packed)} >>\nstream\n"
                .encode() + packed + b"\nendstream")

    def image(w, h, value, extra=""):
        dimensions = f"/Width {w}" if w else ""
        return stream(f"/Type /XObject /Subtype /Image {dimensions} /Height {h} "
                      f"/ColorSpace /DeviceGray /BitsPerComponent 8 {extra}",
                      bytes([value]) * ((w or 10) * h))

    page = (b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] "
            b"/Resources << /XObject << /Im 5 0 R >> >> /Contents 4 0 R >>")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>",
        page, stream("", b"q 300 0 0 300 0 0 cm /Im Do Q"),
        image(width, height, 0, "/SMask 7 0 R" if mask else ""), page,
    ]
    if mask:
        objects.append(image(*mask, 255))
    pdf = bytearray(b"%PDF-1.7\n")
    offsets = []
    for number, obj in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf.extend(f"{number} 0 obj\n".encode() + obj + b"\nendobj\n")
    start = len(pdf)
    size = len(objects) + 1
    pdf.extend(f"xref\n0 {size}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        pdf.extend(f"{offset:010} 00000 n \n".encode())
    pdf.extend(f"trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n".encode())
    return bytes(pdf)


def keyboard(tab):
    # Start at the reader's automatic page focus and use only real keystrokes.
    press = tab.keyboard.press
    tab.wait_for_function("document.activeElement.matches('.paper-area')")
    for _ in range(3):
        press("Shift+Tab")
    assert tab.evaluate("document.activeElement.getAttribute('aria-label')") == "Zoom in"
    press("Enter")
    tab.wait_for_function("""() => {
      const r = document.querySelector('.paper-area')
      return r.scrollWidth > r.clientWidth && document.querySelector('[role=status]').innerText.includes('PDF 1')
    }""")
    for _ in range(15):
        if tab.evaluate("document.activeElement.matches('.paper-area')"):
            break
        press("Tab")
    assert tab.evaluate("document.activeElement.matches('.paper-area')")
    for direction in ("Right", "Left"):
        for _ in range(14):
            press("Arrow" + direction)
            tab.wait_for_timeout(100)
        tab.wait_for_timeout(500)
        left, end = tab.locator(".paper-area").evaluate("r => [r.scrollLeft, r.scrollWidth-r.clientWidth]")
        print(direction, left, end)
        # Compare the actual page edges. Browser gutters can make scrollWidth
        # include extra space beyond the native keyboard scroll range.
        x, right, width = tab.locator(".paper-area").evaluate("""r => {
          const sheet = r.querySelector('.sheet').getBoundingClientRect()
          const start = r.getBoundingClientRect().left
          return [sheet.left - start, sheet.right - start, r.clientWidth]
        }""")
        assert end > 0
        if direction == "Right":
            assert left > 0 and x < 0 and right <= width + 1
        else:
            assert left == 0 and x >= 0 and right > width
        assert "PDF 1 of 2" in tab.get_by_role("status").inner_text()
    for _ in range(15):
        press("Shift+Tab")
        if tab.evaluate("document.activeElement.innerText === 'Next'"):
            break
    press("Enter")
    tab.get_by_text("PDF 2 of 2", exact=False).wait_for()


def check(browser, name, data, valid):
    tab = browser.new_page(viewport={"width": 880, "height": 700})
    tab.set_default_timeout(6000)
    workers = []
    tab.on("worker", lambda worker: workers.append(worker.url))
    try:
        tab.goto(URL)
        tab.locator("input[type=file]").set_input_files(
            {"name": name + ".pdf", "mimeType": "application/pdf", "buffer": data})
        tab.wait_for_function("""() => location.pathname.startsWith('/reader/') ||
          document.querySelector('[role=alert]')""", timeout=35000)
        assert any("pdf.worker" in url for url in workers)
        counts = tab.evaluate("""async () => {
          const db = await new Promise((resolve, reject) => {
            const req = indexedDB.open('discourse-center-reader')
            req.onsuccess = () => resolve(req.result)
            req.onerror = () => reject(req.error)
          })
          const names = ['assets', 'originals', 'positions']
          const tx = db.transaction(names)
          return Promise.all(names.map(name => new Promise((resolve, reject) => {
            const req = tx.objectStore(name).count()
            req.onsuccess = () => resolve(req.result)
            req.onerror = () => reject(req.error)
          })))
        }""")
        canvas = tab.locator(".sheet canvas")
        if tab.url != URL:
            canvas.wait_for()
        pixel = canvas.evaluate("c => [...c.getContext('2d').getImageData(50,50,1,1).data]") if canvas.count() else None
        print(name, counts, pixel)
        if valid:
            assert counts == [1, 1, 1] and pixel == [0, 0, 0, 255]
            if name == "control":
                keyboard(tab)
        else:
            assert counts == [0, 0, 0] and tab.url == URL and tab.get_by_role("alert").is_visible()
            tab.wait_for_timeout(500)
            assert not tab.workers
    finally:
        tab.close()


if __name__ == "__main__":
    failures = []
    with sync_playwright() as playwright:
        binary = os.getenv("CHROME_BIN")
        browser = playwright.chromium.launch(executable_path=binary, channel=None if binary else "chrome")
        print(browser.version)
        for name, options, valid in [
            ("control", {}, True),
            ("valid-mask", {"mask": (10, 10)}, True),
            ("missing-width", {"width": None}, False),
            ("oversized-image", {"width": 6000, "height": 6000}, False),
            ("oversized-mask", {"mask": (5700, 5700)}, False),
            ("combined-extent", {"width": 6000, "mask": (10, 6000)}, False),
        ]:
            try:
                check(browser, name, fixture(**options), valid)
            except Exception as error:
                print("FAIL", name, repr(error))
                failures.append(name)
        browser.close()
    if failures:
        raise SystemExit("Failed regressions: " + ", ".join(failures))
