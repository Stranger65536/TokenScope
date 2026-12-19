"""Optional browser tests for the exact local assets in the Android package. No network."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parent
ENTRY = (HERE.parent / 'app/src/main/assets/index.html').as_uri()
FIXTURE = json.loads((HERE / 'worker-fixture.json').read_text())

def run(browser):
    errors = []
    page = browser.new_page(viewport={"width": 390, "height": 810}, is_mobile=True, has_touch=True)
    page.on("pageerror", lambda e: errors.append(str(e)))
    def click(action):
        page.locator('button[data-action="'+action+'"]').first.click(timeout=4000)
    def has(text):
        expect(page.locator("body")).to_contain_text(text, timeout=3500)
    def fits():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.goto(ENTRY)
    has('21.31M')
    has("12-week activity")
    page.locator(".heat button").first.click()
    click("period:last7")
    page.locator('#graph').tap(position={"x": 32, "y": 42})
    has("details")
    click("day")
    has('Models')
    click("close")
    click("chart")
    click("resetpoint")
    click("metric")
    click("metricSet:cost")
    click("cost")
    has('Unpriced tokens')
    click("close")
    click("calendar")
    page.locator("#from").fill(page.locator("#to").input_value())
    page.locator("#dates button").click()
    has('Estimated cost')
    click("period:last7")
    click("devices")
    click("device:1")
    has("ThinkPad")
    click("devices")
    click("device:-1")
    click("tab:1")
    for axis in ['tools','projects','devices','models']:
        click('axis:'+axis)
        click('group:0')
        fits()
        click("close")
    click('sort')
    click('setSort:cost')
    page.locator('#filter').fill("gpt")
    has("gpt-5.4")
    click('group:0')
    click('find:gpt-5.4')
    click('session:0')
    has("Session ID")
    click('close')
    click('sessionSort')
    click('setSessionSort:messages')
    click('tab:3')
    has('Subscriptions')
    for width in [320, 412, 880]:
        page.set_viewport_size({'width':width, 'height':790})
        for i in range(4):
            click("tab:"+str(i))
            fits()
    for k in ["today","last7","last30","month","allTime"]:
        click("tab:0")
        click("period:"+k)
        for i in [1,2]:
            click("tab:"+str(i))
            fits()
    page.close()

    # Mimic the native JSON bridge with real Worker response fixtures. Only synthetic strings cross it.
    page = browser.new_page(viewport={"width": 360, "height": 760}, is_mobile=True, has_touch=True)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.clock.set_fixed_time("2026-12-18T12:00:00Z")
    fixture = dict(FIXTURE)
    fixture['/api/stats']['periods']['today']['sessions']['codex:workstation-recent']['title'] = '<img src=x onerror="window.bad=1">'
    fixture['/api/stats']['syncSettingsRevisions'] = dict(modelAliases=1,customPricing=1)
    fixture['/api/sync/settings/modelAliases'] = {'value':{'modelAliases':{'example':'model'},'modelAliasGrouping':'off'}}
    fixture['/api/sync/settings/customPricing'] = {'value':[{'modelId':'example','inputPerM':0.3}]}
    page.add_init_script(script="window.fixture="+json.dumps(fixture)+";"+"""
        window.fail=false;
        window.Native={request(id, action, data) {
            const p=JSON.parse(data);
            const ok=action==='connect'?p.secret==='test':action!=='get'||(!window.fail&&!!fixture[p.path]);
            const result=action==='connect'?{url:p.url,stats:fixture['/api/stats']}:
              action==='get'?fixture[p.path]:{connected:false};
            queueMicrotask(()=>onNative(id,ok,ok?result:"Synthetic HTTP 401"));
        }};
    """)
    page.goto(ENTRY)
    click('config')
    page.locator("#url").fill("https://fake.invalid")
    page.locator("#secret").fill("bad")
    page.locator("#connect [type=submit]").click()
    has("Synthetic HTTP 401")
    page.locator("#secret").fill("test")
    page.locator("#connect [type=submit]").click()
    has("268K")
    click("period:today")
    has("46K")
    click("totals")
    has("34,000")
    has("40 tok/s")
    click("close")
    click("tab:2")
    has("<img src=x")
    assert not page.evaluate("!!window.bad")
    assert page.locator('img').count() == 0
    click("session:0")
    has("Session ID")
    click('close')
    click("period:allTime")
    has("No synced sessions")
    click("period:month")
    has("4 synced")
    click("tab:3")
    has("Current limits")
    has("Shared model settings")
    has("Custom prices")
    click("tab:0")
    page.evaluate("window.fail=true")
    click("refresh")
    has("Showing the last snapshot")
    has("268K")
    click("config")
    click("forget")
    click("remove")
    has("Explore demo")
    assert not errors, errors
    print('PASS: demo dimensions, navigation, charts, filters, synthetic Worker login, token accounting, safe text, refresh failure and disconnect')

if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'),headless=True)
        try:
            run(browser)
        finally:
            browser.close()
