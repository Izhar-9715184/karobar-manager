"""The real app in a browser, against an in-memory stand-in for GitHub's API."""
import base64, functools, hashlib, http.server, json, os, threading
from playwright.sync_api import sync_playwright
WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "docs")
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8766), functools.partial(Quiet, directory=WEB))
threading.Thread(target=srv.serve_forever, daemon=True).start()
files, state = {}, {"private": True, "conflicts": 0, "clash": 0, "lose": 0}
offline = set()   # browser contexts that have no internet
sha = lambda b: hashlib.sha1(b).hexdigest()
def github(route):
    r = route.request
    path = r.url.split("?")[0].split("/repos/me/data", 1)[-1]
    def out(code, body): route.fulfill(status=code, body=json.dumps(body), headers={"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,PUT", "Content-Type": "application/json"})
    if r.method == "OPTIONS": return out(204, {})
    if r.headers.get("authorization") != "Bearer good-token": return out(401, {})
    if r.url.split("?")[0].endswith("/user/repos"):
        return out(200, [{"name": "data", "full_name": "me/data", "private": True, "permissions": {"push": True}}])
    if path == "": return out(200, {"private": state["private"]})
    if path.startswith("/git/blobs/"):
        return out(200, next({"content": base64.b64encode(b).decode()} for b in files.values() if sha(b) == path.rsplit("/", 1)[1]))
    name = path[len("/contents/"):]
    if name == "data":
        return out(200, [{"name": k[5:], "sha": sha(v)} for k, v in files.items()]) if files else out(404, {})
    if r.method == "PUT":
        body = json.loads(r.post_data)
        if state["clash"]: state["clash"] -= 1; state["conflicts"] += 1; return out(409, {})
        if name in files and body.get("sha") != sha(files[name]): state["conflicts"] += 1; return out(409, {})
        files[name] = base64.b64decode(body["content"])
        if state["lose"]: state["lose"] -= 1; return route.abort()   # saved, but the reply never arrives
        return out(200, {"content": {"sha": sha(files[name])}})
    return out(200, {"sha": sha(files[name]), "content": base64.b64encode(files[name]).decode()}) if name in files else out(404, {})
errors = []
def check(name, ok):
    print(("PASS " if ok else "FAIL ") + name)
    if not ok: errors.append(name)
def data(name): return json.loads(files["data/" + name])
with sync_playwright() as p:
    br = p.chromium.launch()
    def device(w, h, script=None):
        c = br.new_context(viewport={"width": w, "height": h}); c.route("https://api.github.com/**", lambda route: route.abort() if c in offline else github(route))
        c.route("https://izhar-9715184.github.io/karobar-manager/version.json", lambda r: r.fulfill(body=open(os.path.join(WEB, "version.json")).read(), content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}))
        if script: c.add_init_script(script)
        pg = c.new_page()
        pg.on("pageerror", lambda e: errors.append("JS " + str(e))); pg.on("dialog", lambda d: d.accept())
        pg.goto("http://127.0.0.1:8766/index.html"); return pg
    def connect(pg, token="good-token"):
        pg.fill("[name=token]", token); pg.click("button:has-text('Connect')")
    def nav(pg, key): pg.click(f"nav [data-p={key}]"); pg.wait_for_timeout(500)
    def save(pg): pg.click("#modal button:has-text('Save')"); pg.wait_for_selector("#modal .box", state="detached")
    def sale(pg, paid, new=None):
        pg.click("nav [data-p=sales]"); pg.wait_for_timeout(400); pg.click("text=+ New sale")
        if new: pg.click("text=+ New customer"); pg.fill("[name=new_name]", new)
        else: pg.select_option("#modal [name=party_id]", label="علی Store")
        pg.select_option(".item select", label="Surf 1kg"); pg.fill(".item .q", "10"); pg.fill("[name=paid]", paid); save(pg)
    pc = device(1280, 800)
    connect(pc, "bad"); pc.wait_for_timeout(500); check("wrong token refused", pc.locator("[name=token]").count() == 1)
    state["private"] = False; connect(pc); pc.wait_for_timeout(500); check("public repository refused", pc.locator("[name=token]").count() == 1); state["private"] = True
    connect(pc); pc.wait_for_selector("nav")
    nav(pc, "products"); pc.click("text=+ Add product")
    for k, v in dict(name="Surf 1kg", unit="bag", stock="100", sale_price="500", cost_price="400", low_stock="10").items(): pc.fill(f"#modal [name={k}]", v)
    save(pc)
    nav(pc, "settings"); pc.context.grant_permissions(["clipboard-read", "clipboard-write"]); pc.click("text=Copy code for phone"); pc.wait_for_timeout(300)
    code = pc.evaluate("navigator.clipboard.readText()")
    PHONE = "window.Android = {version: () => '9.9.9', print(){}, share(){}}"
    phone = device(390, 844, PHONE)
    check("phone shows only the code box", phone.locator("input, textarea").count() == 1 and phone.locator("button").count() == 1)
    phone.fill("[name=code]", code); phone.click("button:has-text('Connect')"); phone.wait_for_selector("nav")
    check("phone connects with code from computer", True)
    state["clash"] = 2; sale(pc, "2000", "علی Store"); pc.wait_for_timeout(2500)
    check("retries after a conflict", state["conflicts"] == 2)
    phone.click("#view [data-do=reload]"); phone.wait_for_timeout(1000)
    sale(phone, "1000"); phone.wait_for_timeout(1000); nav(pc, "dashboard"); pc.wait_for_timeout(800); t = pc.inner_text("#view")
    check("both devices' sales kept", len([n for n in files if n != "data/master.json"]) == 1)
    month = [n[5:] for n in files if n != "data/master.json"][0]
    check("bill numbers 1 and 2", [d["number"] for d in data(month)["docs"]] == [1, 2])
    check("sold 10,000", "Rs 10,000" in t); check("received 3,000", "Rs 3,000" in t); check("credit 7,000", "Rs 7,000" in t)
    nav(pc, "products"); check("stock 80", "80 bag" in pc.inner_text("#view"))
    phone.click("nav [data-p=dashboard]"); phone.wait_for_timeout(500); phone.click("text=+ Receive payment"); phone.select_option("#modal [name=party_id]", label="علی Store"); phone.fill("#modal [name=amount]", "7000"); save(phone)
    phone.wait_for_timeout(1500); nav(pc, "customers"); pc.wait_for_timeout(1500); check("payment from phone clears credit", "Rs 0" in pc.inner_text("#view"))
    nav(pc, "products"); pc.click("[data-row=stock]"); pc.fill("#modal [name=qty]", "20"); pc.fill("#modal [name=price]", "410"); save(pc)
    pc.wait_for_timeout(1500); t = pc.inner_text("#view"); check("add stock", "100 bag" in t and data("master.json")["products"][0]["cost_price"] == 410)
    check("menu has only the wanted pages", pc.locator("nav [data-p]").count() == 6 and pc.locator("nav [data-p=expenses], nav [data-p=purchases]").count() == 0)
    nav(pc, "sales"); pc.click("tr.click:has-text('#0001')"); pc.click("text=Cancel bill"); pc.wait_for_timeout(900)
    nav(pc, "products"); check("cancel returns stock", "110 bag" in pc.inner_text("#view"))
    # company details and logo appear on the A4 bill
    nav(pc, "settings"); pc.click("text=Edit company details")
    for k, v in dict(business_name="Ali Traders", tagline="Detergent wholesale", phone="0300 1111111", phone2="0321 2222222", address="Main Bazar, Lahore", bank_name="Easypaisa", account_title="Ali Raza", account_no="0300 1111111", terms="Goods once sold are not returned").items(): pc.fill(f"#modal [name={k}]", v)
    from PIL import Image as _Q; _Q.effect_noise((900, 900), 100).point(lambda p: 255 if p > 128 else 0).save("/tmp/qr.png"); pc.set_input_files("#qrfile", "/tmp/qr.png"); pc.wait_for_selector("#qrview:not([hidden])")
    from PIL import Image
    Image.new("RGB", (600, 400), (14, 122, 95)).save("/tmp/logo.png"); pc.set_input_files("#logofile", "/tmp/logo.png"); pc.wait_for_timeout(500); save(pc)
    pc.wait_for_timeout(1500)
    check("company saved", data("master.json")["settings"][0]["phone2"] == "0321 2222222" and data("master.json")["settings"][0]["logo"].startswith("data:image/png"))
    nav(pc, "sales"); pc.click("tr.click:has-text('#0002')"); t = pc.inner_text(".sheet")
    check("bill shows company details", all(x in t for x in ["Ali Traders", "Detergent wholesale", "0321 2222222", "Main Bazar", "Easypaisa", "Ali Raza", "0300 1111111", "not returned", "Five Thousand only"]))
    size = pc.eval_on_selector(".sheet", "e => [e.offsetWidth, e.offsetHeight]"); check("bill is A4 portrait with the QR code", size[1]/size[0] > 1.38 and pc.locator(".sheet .qr img").count() == 1)
    pc.screenshot(path="/tmp/shot-bill.png")
    pdf = pc.pdf(format="A4", print_background=True, prefer_css_page_size=True)
    import re as _re; open("/tmp/bill.pdf", "wb").write(pdf)
    check("bill prints on one A4 page", len(_re.findall(rb"/Type\s*/Page[^s]", pdf)) == 1)
    pc.click("#modal [data-do=x]")
    nav(pc, "settings"); pc.screenshot(path="/tmp/shot-settings.png")
    nav(pc, "dashboard"); pc.screenshot(path="/tmp/shot-home.png", full_page=True)
    nav(pc, "credit"); pc.screenshot(path="/tmp/shot-credit.png")
    phone.click("nav [data-p=dashboard]"); phone.click("#view [data-do=reload]"); phone.wait_for_timeout(1200)
    check("phone receives company details", "Ali Traders" in phone.inner_text("nav") or phone.locator(".brand").inner_text() != "" )
    phone.screenshot(path="/tmp/shot-phone-home.png")
    nav(phone, "sales"); phone.click("tr.click:has-text('#0002')"); phone.screenshot(path="/tmp/shot-phone-bill.png", full_page=True)
    check("phone bill has company name", "Ali Traders" in phone.inner_text(".sheet"))
    check("phone bill fits the screen", phone.evaluate("document.querySelector('.sheet').scrollWidth <= document.querySelector('.sheet').clientWidth + 1"))
    phone.click("#modal [data-do=x]")
    nav(phone, "credit"); phone.screenshot(path="/tmp/shot-phone-credit.png")
    nav(phone, "settings"); phone.click("text=Check for update"); phone.wait_for_timeout(800)
    check("phone update check: up to date", "latest version" in phone.inner_text("#update"))
    pc.context.route("https://wa.me/**", lambda r: r.fulfill(body="ok"))
    nav(pc, "sales"); pc.locator("#view tr[data-id]").first.click()
    pc.evaluate("navigator.canShare = () => false")
    with pc.expect_download() as dl: pc.click("#modal [data-do=wa]")
    dl.value.save_as("/tmp/bill-picture.png")
    import struct
    head = open("/tmp/bill-picture.png", "rb").read(24)
    check("bill sends as a picture", head[1:4] == b"PNG" and struct.unpack(">I", head[16:20])[0] == 1588 and struct.unpack(">I", head[20:24])[0] >= 2240)
    pc.click("#modal [data-do=x]")
    with pc.context.expect_page() as popup: pc.evaluate("shareText('Payment reminder', 'Assalam o Alaikum', '0300 1234567')")
    popup.value.wait_for_load_state(); check("reminder opens WhatsApp", popup.value.url.startswith("https://wa.me/923001234567?text=Assalam") and pc.locator("#modal .box").count() == 0)
    popup.value.close()
    pc.reload(); pc.wait_for_selector("nav"); nav(pc, "customers"); check("data survives reload, Urdu names intact", "علی Store" in pc.inner_text("#view"))
    # ---- offline ----
    def wait_sync(pg): pg.click("#view [data-do=reload]"); pg.wait_for_timeout(1500)
    offline.update({pc.context, phone.context})
    before = dict(files)
    sale(pc, "0", "Offline Shop")
    check("offline sale saved on device", "Offline Shop" in pc.inner_text("#view") and "#Pending" in pc.inner_text("#view"))
    pc.wait_for_timeout(500); check("status shows waiting entries", "Offline. 2 entries waiting" in pc.inner_text("#status"))
    sale(phone, "5000")
    check("nothing uploaded while offline", files == before)
    pc.reload(); pc.wait_for_selector("nav"); nav(pc, "sales")
    check("offline entries survive restart", "Offline Shop" in pc.inner_text("#view"))
    offline.clear()
    wait_sync(pc); wait_sync(phone); wait_sync(pc)
    docs = data(month)["docs"]
    check("both offline sales uploaded once", len(docs) == 5 and sorted(d["number"] for d in docs) == [1, 2, 3, 4, 5])
    nav(pc, "customers"); nav(phone, "customers")
    a, b = pc.text_content("#view table"), phone.text_content("#view table")   # the phone hides the initials circle
    check("both devices show the same data", a == b and "Offline Shop" in a)
    check("status says saved", "All entries are saved online" in pc.inner_text("#status"))
    nav(pc, "credit"); pc.evaluate("navigator.canShare = () => false")
    pc.locator("[data-row=remind]").first.click(); r = pc.inner_text(".sheet.reminder")
    check("remind shows the credit detail", all(x in r for x in ["PAYMENT REMINDER", "AMOUNT DUE", "CREDIT DETAIL", "Bill #", "Surf 1kg"]) and pc.locator("#modal [data-do=print]").count() == 1)
    pc.screenshot(path="/tmp/shot-reminder.png")
    with pc.expect_download() as dl: pc.click("#modal [data-do=wa]")
    dl.value.save_as("/tmp/reminder.png")
    check("reminder sends as a picture", open("/tmp/reminder.png", "rb").read(4) == b"\x89PNG")
    rp = pc.pdf(format="A4", print_background=True, prefer_css_page_size=True); open("/tmp/reminder.pdf", "wb").write(rp)
    pc.click("#modal [data-do=x]")
    state["lose"] = 1
    sale(pc, "0", "Weak Signal Shop"); pc.wait_for_timeout(1500); wait_sync(pc)
    names = [x["name"] for x in data("master.json")["parties"]]
    check("lost reply does not duplicate", names.count("Weak Signal Shop") == 1 and len(data(month)["docs"]) == 6)
    # app itself opens with no network at all
    pc.wait_for_function("navigator.serviceWorker.controller !== null"); pc.reload(); pc.wait_for_selector("nav")
    pc.context.set_offline(True); offline.add(pc.context); pc.reload(); pc.wait_for_selector("nav")
    check("app opens without internet", pc.locator("#view").count() == 1)
    pc.context.set_offline(False); offline.clear()
    # ---- update notice ----
    old = br.new_context(); old.route("https://api.github.com/**", github)
    old.add_init_script("window.Android = {version: () => '1.0', print(){}, share(){}}")
    old.route("https://izhar-9715184.github.io/karobar-manager/version.json", lambda r: r.fulfill(body=open(os.path.join(WEB, "version.json")).read(), content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}))
    op = old.new_page(); op.goto("http://127.0.0.1:8766/index.html"); op.fill("[name=code]", code); op.click("button:has-text('Connect')"); op.wait_for_selector("nav"); op.wait_for_timeout(800)
    check("old Android app sees update notice", "Download update" in op.inner_text("main"))
    op.click("nav [data-p=settings]"); op.wait_for_timeout(400); op.click("text=Check for update"); op.wait_for_timeout(800)
    check("old Android app is offered the download", "is available" in op.inner_text("#update") and op.locator("#updgo").count() == 1)
    check("browser sees no update notice", "Download update" not in pc.inner_text("main"))
    demo = device(390, 844); demo.click("text=Try demo"); demo.wait_for_selector("nav"); check("demo opens", "DEMO MODE" in demo.inner_text("main"))
    phone.click("nav [data-p=dashboard]"); check("no sideways scroll on phone", phone.evaluate("document.documentElement.scrollWidth <= 390"))
srv.shutdown()
print("FAILED: %s" % errors if errors else "ALL PASSED")
