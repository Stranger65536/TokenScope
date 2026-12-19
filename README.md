# TokenScope for Android

TokenScope is an independent, read-only mobile dashboard for a [Javis603/token-monitor](https://github.com/Javis603/token-monitor) Cloudflare Worker. It reads the same usage summaries as other hub clients. Existing desktop apps or agents must already be uploading usage. You can try the dashboard without a hub by choosing **Explore demo**.

<img width="539" height="683" alt="image" src="https://github.com/user-attachments/assets/0215724d-9e79-41d0-b923-510f27e8fc9e" />


## First connection

1. Use a phone with Android 8.0 or newer and an up-to-date Android System WebView. Install the signed APK or run the project from Android Studio.
2. Tap **Connect your hub**. Enter the final HTTPS address of your Worker, for example `https://your-hub.example.workers.dev`. A deployment prefix is supported. A trailing `/api` or `/api/stats` is removed.
3. Enter the value of the Worker's `TOKEN_MONITOR_SECRET` on the phone. Use the same shared secret as the uploading agent. A Cloudflare account API token is unrelated to this field. Leave the URL free of credentials and query parameters.
4. Tap **Connect**. The app validates the returned period totals before saving the connection. Tap the circular arrow for a fresh snapshot. The app also refreshes when returning to a visible dashboard after two minutes if no dialog or search is active.

**Connection settings** let you replace the hub or erase the saved credentials. Disconnecting has no effect on the Worker. This client does not require public stats or a new Worker deployment. Interactive Cloudflare Access sign-in, browser redirects, service tokens and public-only stats are outside this build's connection flow.

## Explore the data

| Screen | Things to try |
| --- | --- |
| Overview | Tap the metric title to chart cost or a token category. Switch between a curve and bars. Drag across a chart and tap the selected date for exact counts. Tap the percentage to see the preceding period. |
| Token mix | Tap **Details** for exact input, output, cache reads, writes, unknown tokens, cost and timed generation speed when available. |
| Activity | Check active days, message counts, duration and peak usage. Open the date ledger or tap the 12-week activity calendar to inspect a day. |
| Breakdown | Rank models, tools, workspaces and devices by tokens or estimated cost. On supported axes, rank by individual token categories. The ring and percentages describe the listed rows after search. Tap a row to inspect it. |
| Sessions | Search by title, project, model, tool, device or ID. Sort by recency, tokens, cost, messages or output. Tap a row to inspect context, reasoning, timing, models and providers where supplied. |
| Hub | Inspect current quotas and resets, devices, collector health, shared plans, top-ups, model aliases and custom rates when enabled. Quotas and plan records are current snapshots independent of the date filter. |

The calendar offers Today, Yesterday, This week (Monday start), 7, 30 or 90 days, This month, All time, and inclusive custom ranges up to 370 days. Use **All devices** to narrow the view. The Devices comparison always lists the fleet. The interface is English, estimated usage costs are in USD, and plan amounts keep their original currency. On large screens the overview uses two columns.

## Where the numbers come from

The integration was checked against the [Worker source](https://github.com/Javis603/token-monitor/tree/812c70a14b0c0d07ec11e9b0504be13950f0fe89/worker) and [Hub API contract](https://github.com/Javis603/token-monitor/blob/812c70a14b0c0d07ec11e9b0504be13950f0fe89/docs/API.md) at commit `812c70a14b0c0d07ec11e9b0504be13950f0fe89` (Worker package 0.109.0).

| Authenticated GET | Use |
| --- | --- |
| `/api/stats` | Required. Authoritative today, month and lifetime totals, device summaries, inline sessions, projects, quota windows and revision markers. |
| `/api/history` | Daily trend, monthly history, activity summary and optional compact calendar. The device records or stats preview can provide a fallback. |
| `/api/devices` | Per-device History, availability flags and live window alignment. |
| `/api/fixed-ranges` | Available device publications for recent sessions and projects. An exact matching legacy range or complete date slices are required. |
| `/api/all-time-projects` | Reconstruct omitted project rollups using revision-checked pages and SHA-256 verification. |
| `/api/subscriptions`, `/api/health` | Shared subscriptions and runtime information. |
| `/api/sync/settings/{modelAliases,customPricing,limitAccountPresentation}` | Read only when a nonzero revision is advertised. The Hub screen shows synced prices and aliases. Charts retain upstream accounting IDs and reported costs. |

### Reading partial data

- Daily records are grouped by reported calendar date. A device's live day replaces its matching history bucket when at least as complete. It is never added twice. The latest reported local date anchors the aggregate calendar when time zones differ. The app flags mixed dates. Last-use timestamps display in the phone's time zone.
- Today, Month and All use the hub's native totals. All-time trends use months. Other periods use daily records or a matching complete range publication. A comparison uses the previous equal number of calendar days if covered and nonzero. A live day may be unfinished.
- Detailed daily history is normally retained for up to 370 days. The optional all-time compact calendar contains totals without every component. Token category coverage is often shorter, typically 30 recent days. Missing component evidence stays unclassified. Category charts with unavailable points explain the gap. Device history may be disabled, late or omitted. History-only periods carry a warning when the fleet cannot be verified.
- The token mix uses disjoint uncached input, cache read, cache write, output and unclassified counts. The hit rate divides reads by known input including cache reads and writes. Misses include writes. Reasoning is informational and never added again to normalized output. Context is a live gauge. Throughput divides timed output by the sum of reported durations in seconds. Concurrent durations may overlap.
- Cost is the hub's known estimate, and unpriced token counts are shown where reported. Subscriptions are a separate expense record.
- The Worker can omit sessions and projects to fit upload limits. Today and Month can carry inline details. Some deployments publish 31 daily slices or four legacy ranges. Long-range and all-time session lists are generally unavailable. The UI never estimates a period's usage from a session's last timestamp. Session counts use accounting keys. A native conversation spanning multiple keys may contribute several rows.
- No prompt or response text is requested. Session titles depend on both hub and producer opt-in. Historical quota samples remain on the desktop. There is no edit, ingest, remote device deletion, SSE stream or background service in this build.

## Architecture and privacy

The Java activity hosts a local HTML/CSS/JavaScript dashboard in Android System WebView. The local origin `https://app.tokenscope.invalid` is served from APK assets. The app rejects other navigations, remote web resources, file access, redirects and cleartext traffic. The only manifest permission is Internet access. There are no analytics libraries, external chart libraries or remote fonts.

A small native bridge verifies HTTPS responses, allows only the above GET endpoints and places the shared secret in the Authorization header. Its connection record is encrypted with AES-GCM using an Android Keystore key. The app excludes preferences from backup and clears the key on disconnect. A read-only app does not change the privileges of a hub's shared secret. Enter it only for a trusted Worker address. The app keeps usage snapshots in memory and has no persistent history cache. Refresh failures keep the last loaded snapshot visible with a warning.

Responses are limited to 16 MiB after decompression. Individual range reads have additional request and size limits. Very large deployments may show partial data. Use the app's Hub screen for optional endpoint failures. Check that the Worker and agents have compatible versions if recent session pages are missing. If WebView cannot start, update Android System WebView and Chrome and restart the app.

## Build and sign

Use Android Studio with JDK 17 or 21, Android SDK platform 35 and Build Tools 35.0.0. The project pins Android Gradle Plugin 8.9.2 and Gradle 8.11.1. There are no application library dependencies. Gradle needs Internet access on its first build.

Open the directory containing `settings.gradle`. Run the app configuration or use the supplied wrapper.

```sh
./gradlew :app:assembleDebug :app:lintDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

On Windows, run `gradlew.bat :app:assembleDebug :app:lintDebug`. For your own updateable APK, use **Build → Generate Signed Bundle / APK → APK** and keep your keystore. The supplied standalone release APK uses a separate one-off key. It cannot be updated in place by a build signed with another key. Uninstalling clears this app's saved connection. No signing keys or personal connection details are in this source archive.

## Reproduce the checks

The checked-in fixture comes from an unmodified Token Monitor Worker Durable Object with in-memory storage, a fixed clock and two synthetic devices. It contains invented data only. Node 22+ and a JDK run the local checks without an external service.

```sh
node --test test/*.test.cjs
javac --release 17 -d build/url-tests app/src/main/java/dev/tokenscope/HubEndpoint.java test/java/HubEndpointTest.java
java -cp build/url-tests dev.tokenscope.HubEndpointTest
```

The final range round trip is optional. For the full test run, place the pinned upstream source at `../upstream` and run the following commands from this project.

```sh
node test/worker-fixture.mjs ../upstream
TOKEN_MONITOR_ROOT=../upstream node --test test/*.test.cjs
```

For the UI checks use Python 3 with Playwright and Chromium. Set `CHROMIUM_BIN` if using an existing Chromium binary. These checks exercise the bundled assets with a simulated native callback and the real Worker response fixture. They do not contact any production instance.

```sh
python -m pip install playwright
python -m playwright install chromium
python test/dashboard_test.py
python tools/demo.py
```

The last command generates a single-file, offline dashboard preview. It uses synthetic data, makes no network requests and has no login form. Opening `app/src/main/assets/index.html` directly also starts demo mode.

## Source map and notices

- `app/src/main/java/dev/tokenscope/` contains the activity, web bridge, credential storage, endpoint rules and HTTPS client.
- `app/src/main/assets/engine.js` handles calendar math, aggregation and token accounting. `ranges.js` reads immutable paged data. `app.js`, `ui.js` and `app.css` provide the interface. `demo.js` creates sample wire data.
- `test/` contains accounting, Worker, URL and browser tests. The optional GitHub Actions workflow builds both variants and runs the local unit checks on pushes and pull requests.
- [Manrope](https://github.com/google/fonts/tree/main/ofl/manrope) is bundled under the SIL Open Font License in `app/src/main/assets/Manrope-OFL.txt`. The Gradle wrapper is distributed under the Apache License 2.0. The upstream project is MIT licensed. Its notice is included in `notices/Token-Monitor.txt`.

## Android device smoke test

A small Android instrumentation test is included. Use a fresh debug app installation on a test phone or a hardware-accelerated emulator. The runner checks for saved preferences before launching and skips connection attempts. It verifies the password field, demo total, chart SVG, period switch, model chart, session details and Hub tab. It runs entirely on sample data.

```sh
./gradlew :app:assembleDebug :app:assembleDebugAndroidTest
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w dev.tokenscope.test/dev.tokenscope.DashboardSmoke
```

The expected output contains `TokenScope device smoke test passed`.

## Verification for this build

Debug, release and instrumentation APKs compiled, Android lint passed and the standalone release signature was verified. All 20 accounting and range checks passed with the pinned upstream source, including a full 31-day session publication and paged projects. The URL tests, Worker fixture regeneration, browser interactions, offline demo and dashboard assets extracted from the signed APK passed. Android Keystore encryption, readback and clearing were exercised on an Android 15 emulator.

End-to-end Android rendering is unverified. This software-only emulator crashed inside its x86-64 Chromium WebView renderer at the same instruction for both the app and the system WebView shell on a blank page. The release includes renderer recovery and the device test above is compiled but has not been run successfully. The login UI was exercised with synthetic API responses. No private Cloudflare deployment or credentials were used.
