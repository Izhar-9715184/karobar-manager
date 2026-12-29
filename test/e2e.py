"""End to end: real Postgres + PostgREST + the real app in a browser."""
import json, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = "http://127.0.0.1:8765"
op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def api(method, path, body=None, token=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    try:
        with op.open(urllib.request.Request(BASE + path, json.dumps(body).encode() if body is not None else None, h, method=method)) as r:
            t = r.read(); return r.status, json.loads(t) if t else None
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"null")
errors = []
def check(name, ok):
    print(("PASS " if ok else "FAIL ") + name)
    if not ok: errors.append(name)
with sync_playwright() as p:
    br = p.chromium.launch()
    def device(w, h):
        pg = br.new_context(viewport={"width": w, "height": h}).new_page()
        pg.on("pageerror", lambda e: errors.append("JS " + str(e)))
        pg.on("dialog", lambda d: d.accept())
        pg.goto(BASE + "/index.html"); return pg
    def connect(pg, email, name, signup=True):
        pg.fill("[name=url]", BASE); pg.fill("[name=key]", "test-anon-key"); pg.click("button:has-text('Connect')")
        pg.fill("[name=name]", name); pg.fill("[name=email]", email); pg.fill("[name=pw]", "secret123")
        pg.click("text=Create account" if signup else "button[name=in]")
    def nav(pg, key): pg.click(f"nav [data-p={key}]"); pg.wait_for_timeout(500)
    def save(pg): pg.click("#modal button:has-text('Save')"); pg.wait_for_selector("#modal .box", state="detached")
    pc = device(1280, 800); connect(pc, "owner@x.pk", "Owner"); pc.wait_for_selector("nav")
    nav(pc, "products"); pc.click("text=+ Add product")
    for k, v in dict(name="Surf 1kg", unit="bag", opening_stock="100", sale_price="500", cost_price="400", low_stock="10").items(): pc.fill(f"#modal [name={k}]", v)
    save(pc); pc.wait_for_selector("td:has-text('Surf 1kg')")
    nav(pc, "sales"); pc.click("text=+ New sale"); pc.click("text=+ New customer")
    pc.fill("[name=new_name]", "Ali Store"); pc.fill("[name=new_phone]", "03001234567")
    pc.select_option(".item select", label="Surf 1kg"); pc.fill(".item .q", "10"); pc.fill("[name=paid]", "2000"); save(pc)
    pc.wait_for_selector("td:has-text('Ali Store')")
    phone = device(390, 844); connect(phone, "staff@x.pk", "Salesman"); phone.wait_for_selector("text=Waiting for approval")
    check("new account waits for approval", True)
    tok = api("POST", "/auth/v1/token", {"email": "staff@x.pk", "password": "secret123"})[1]["access_token"]
    check("pending user reads nothing", api("GET", "/rest/v1/docs?select=*", token=tok)[1] == [])
    check("pending user cannot sell", api("POST", "/rest/v1/rpc/save_doc", {"p": {"id": "11111111-1111-1111-1111-111111111111", "kind": "sale", "items": []}}, tok)[0] >= 400)
    check("anonymous cannot read", api("GET", "/rest/v1/parties?select=*")[0] >= 400)
    check("anonymous cannot run functions", api("POST", "/rest/v1/rpc/join_business", {"p_name": "x"})[0] >= 400)
    nav(pc, "settings"); pc.select_option("select[data-user]", "staff"); pc.wait_for_timeout(700)
    phone.click("text=Check again"); phone.wait_for_selector("nav")
    check("staff menu hides owner pages", phone.locator("nav [data-p=reports]").count() == 0)
    check("phone sees the PC's sale: credit 3,000", "Rs 3,000" in phone.inner_text("#view"))
    phone.click("text=+ Receive payment"); phone.select_option("#modal [name=party_id]", label="Ali Store"); phone.fill("#modal [name=amount]", "1000"); save(phone)
    nav(pc, "dashboard"); pc.wait_for_timeout(700); t = pc.inner_text("#view")
    check("PC: sold 5,000", "Rs 5,000" in t); check("PC: received 3,000", "Rs 3,000" in t); check("PC: owes 2,000", "Rs 2,000" in t)
    check("PC: profit 1,000", "Rs 1,000" in t)
    nav(pc, "products"); check("stock is 90", "90 bag" in pc.inner_text("#view"))
    pid = api("GET", "/rest/v1/products?select=id", token=tok)[1][0]["id"]
    doc = api("GET", "/rest/v1/docs?select=id", token=tok)[1][0]["id"]
    def rpc(**kw):
        d = dict(id="22222222-2222-2222-2222-222222222222", kind="sale", date="2026-12-28", discount=0, paid=0, items=[dict(product_id=pid, qty=1, price=500)]); d.update(kw)
        return api("POST", "/rest/v1/rpc/save_doc", {"p": d}, tok)
    check("walk-in cannot take credit", rpc()[0] >= 400)
    check("paid above bill refused", rpc(paid=900)[0] >= 400)
    check("staff cannot purchase", rpc(kind="purchase", paid=500)[0] >= 400)
    check("negative quantity refused", rpc(items=[dict(product_id=pid, qty=-1, price=500)], paid=-500)[0] >= 400)
    api("PATCH", f"/rest/v1/docs?id=eq.{doc}", {"void": True}, tok)
    check("staff cannot cancel a bill", api("GET", "/rest/v1/docs?select=void", token=tok)[1] == [{"void": False}])
    check("staff cannot edit totals", api("PATCH", f"/rest/v1/docs?id=eq.{doc}", {"total": 1}, tok)[0] >= 400)
    check("staff cannot see expenses", api("GET", "/rest/v1/expenses?select=*", token=tok)[1] == [])
    check("retry does not duplicate", rpc(paid=500)[0] == 200 and rpc(paid=500)[0] == 200 and len(api("GET", "/rest/v1/docs?select=id", token=tok)[1]) == 2)
    nav(pc, "expenses"); pc.click("text=+ Add expense"); pc.fill("#modal [name=category]", "Rent"); pc.fill("#modal [name=amount]", "300"); save(pc)
    nav(pc, "purchases"); pc.click("text=+ New purchase"); pc.click("text=+ New supplier"); pc.fill("[name=new_name]", "Surf Factory")
    pc.select_option(".item select", label="Surf 1kg"); pc.fill(".item .q", "20"); pc.fill("[name=paid]", "0"); save(pc)
    nav(pc, "products"); check("stock after purchase 109", "109 bag" in pc.inner_text("#view"))
    nav(pc, "reports"); r = pc.inner_text("#view"); check("report net profit 1,100-300=800", "Rs 800" in r); pc.screenshot(path="reports.png")
    nav(pc, "sales"); pc.click("tr.click:has-text('Ali Store')"); pc.click("text=Cancel bill"); pc.wait_for_timeout(900)
    nav(pc, "products"); check("cancel returns stock (119)", "119 bag" in pc.inner_text("#view"))
    nav(pc, "customers"); check("cancel clears credit, shows advance", "Advance Rs 1,000" in pc.inner_text("#view"))
    pc.click("tr.click:has-text('Ali Store')"); check("ledger opens", "Balance" in pc.inner_text("#modal")); pc.click("#modal [data-do=x]")
    nav(pc, "dashboard"); pc.screenshot(path="pc.png")
    phone.click("nav [data-p=sales]"); phone.click("text=+ New sale"); phone.wait_for_timeout(300); phone.screenshot(path="phone-sale.png")
    check("hidden new-customer box stays hidden", not phone.locator("#newbox").is_visible())
    phone.click("#modal >> text=Cancel"); nav(phone, "dashboard"); phone.screenshot(path="phone.png")
    check("phone has no sideways scroll", phone.evaluate("document.documentElement.scrollWidth <= 390"))
    # second device joins with the setup code
    code = (nav(pc, "settings"), pc.input_value("textarea[readonly]"))[1]
    d3 = device(390, 844); d3.fill("[name=code]", code); d3.click("button:has-text('Connect')"); check("setup code connects", d3.locator("[name=email]").count() == 1)
    demo = device(390, 844); demo.click("text=Try demo"); demo.wait_for_selector("nav"); check("demo opens", "DEMO MODE" in demo.inner_text("#view, main"))
print("\nFAILED:" if errors else "\nALL PASSED", errors if errors else "")
