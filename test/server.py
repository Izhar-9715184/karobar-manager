import base64, hashlib, hmac, json, os, subprocess, time, urllib.request, urllib.error, http.server
SECRET = b"local-test-secret-local-test-secret-123"
WEB = os.path.join(os.path.dirname(__file__), "..", "docs")
b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
def jwt(sub):
    h = b64(b'{"alg":"HS256","typ":"JWT"}') + "." + b64(json.dumps({"sub": sub, "role": "authenticated", "exp": int(time.time()) + 3600}).encode())
    return h + "." + b64(hmac.new(SECRET, h.encode(), hashlib.sha256).digest())
def sql(q, **v):
    args = ["psql", "-h", "127.0.0.1", "-U", "postgres", "-d", "kb", "-tAq"]
    for k, x in v.items(): args += ["-v", f"{k}={x}"]
    return subprocess.run(args, input=q, capture_output=True, text=True, env={**os.environ, "PGPASSWORD": "pw"}).stdout.strip()
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=WEB, **k)
    def log_message(s, *a): pass
    def send(s, code, body):
        s.send_response(code); s.send_header("Content-Type", "application/json"); s.send_header("Content-Length", str(len(body))); s.end_headers(); s.wfile.write(body)
    def do_GET(s): s.proxy() if s.path.startswith("/rest/") else super().do_GET()
    def do_PATCH(s): s.proxy()
    def do_POST(s):
        if not s.path.startswith("/auth/"): return s.proxy()
        d = json.loads(s.rfile.read(int(s.headers["Content-Length"])))
        if "signup" in s.path:
            u = sql("insert into auth.users(email,password) values (:'e', :'p') returning id;", e=d["email"], p=d["password"])
        else:
            u = sql("select id from auth.users where email=:'e' and password=:'p';", e=d.get("email", ""), p=d.get("password", ""))
        if not u: return s.send(400, b'{"msg":"Invalid login"}')
        s.send(200, json.dumps({"access_token": jwt(u), "refresh_token": u}).encode())
    def proxy(s):
        n = int(s.headers.get("Content-Length") or 0)
        head = {k: s.headers[k] for k in ("Content-Type", "Authorization", "Prefer") if s.headers.get(k)}
        req = urllib.request.Request("http://127.0.0.1:3999" + s.path[len("/rest/v1"):], s.rfile.read(n) if n else None, head, method=s.command)
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req) as r: s.send(r.status, r.read())
        except urllib.error.HTTPError as e: s.send(e.code, e.read())
http.server.ThreadingHTTPServer(("127.0.0.1", 8765), H).serve_forever()
