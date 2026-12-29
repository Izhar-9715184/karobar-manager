"""Installs the APK on a running emulator, cuts the internet, opens the app and starts demo mode."""
import re, subprocess, sys, time
def adb(*a, **k): return subprocess.run(["adb", *a], capture_output=True, timeout=120, **k).stdout
def screen():
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
    return adb("shell", "cat", "/sdcard/ui.xml").decode("utf-8", "replace")
def wait_for(text, shot):
    for _ in range(40):
        xml = screen()
        if "isn't responding" in xml:   # a slow emulator's system dialog, not our app
            tap(xml, "Wait")
        elif text in xml:
            open(shot, "wb").write(adb("exec-out", "screencap", "-p")); return xml
        time.sleep(3)
    open(shot, "wb").write(adb("exec-out", "screencap", "-p"))
    print(xml[:3000]); print(adb("logcat", "-d", "-t", "200", "chromium:V", "AndroidRuntime:E", "*:S").decode("utf-8", "replace"))
    sys.exit("FAIL: did not see " + text)
def tap(xml, text):
    node = next(n for n in re.findall(r"<node [^>]*>", xml) if text in n)
    x1, y1, x2, y2 = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups())
    adb("shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))
print(adb("install", "-r", sys.argv[1]).decode())
adb("shell", "svc", "wifi", "disable"); adb("shell", "svc", "data", "disable")
adb("shell", "am", "start", "-W", "-n", "com.karobar.manager/.MainActivity")
xml = wait_for("Try demo", "screen1.png"); print("PASS app opens without internet")
tap(xml, "Try demo")
wait_for("DEMO MODE", "screen2.png"); print("PASS demo mode works")
