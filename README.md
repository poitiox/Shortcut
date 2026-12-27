# Shortcut

Walking, subway, and time-limited dining planning for Shenzhen University and its surrounding area. Map calculations are performed locally, and you can open [index.html](index.html) directly. When accessed over HTTP, place search prioritizes the same-origin directory API.

## Setup and verification

Run these commands from the project root with Node.js 26 and npm. Browser tests use Microsoft Edge by default. To use a local installation of Google Chrome, run `$env:BROWSER_CHANNEL = "chrome"` in PowerShell before starting the tests.

| Command                | Purpose                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`               | Install the development tools at the versions specified in the lockfile.                                                                                |
| `npm run dev`          | Generate the local place directory and start the [development server](http://127.0.0.1:8080/).                                                          |
| `npm run check`        | Run ESLint, Prettier, and snapshot checks, then build the production site.                                                                              |
| `npm run build`        | Build the site in `dist/` using the bundled map data.                                                                                                   |
| `npm run preview`      | Serve the production build at the [local preview URL](http://127.0.0.1:4173/).                                                                          |
| `npm test`             | Test route planning and reachability calculations.                                                                                                      |
| `npm run test:browser` | Open the local HTML file and test interactions, synthetic GPS tracks, and map controls.                                                                 |
| `npm run test:preview` | Rebuild the site and test the API, core workflows, and error handling on a temporary HTTP server. The server stops automatically when the tests finish. |

## Try it out

The interface and place names are in Chinese. The walkthroughs below use English translations of the controls and romanized place names.

1. **Plan a subway transfer and reverse the trip.** Start at Zhiteng Building, search for Zhongshan Park Station, and select **Go here**. Expand the directions to see the transfer at Nanyou Station. Reverse the trip and check the order of the lines. Change the starting point to Shenzhen University South Station to compare station-to-station and door-to-door times.
2. **Find a meal that fits your schedule.** Reload the page, select the location button in the lower-right corner, and open **Reachable area**. Switch travel modes and open the dining list. Keep the meal duration at 20 minutes and reduce the total time budget from 40 to 39 minutes. The South Campus Dining Hall should disappear from the list. Select a remaining restaurant to plan your route.
3. **Record a walk and review a shortcut.** Import a GPX file or grant location access to record a walk. Preview candidate segments before saving them. A shortcut becomes eligible for review once the app groups three independent recordings of the same path. Mark it as open only after confirming on site that pedestrians can use it at all hours. Reviews apply only in the current browser. Closing a shortcut triggers a route recalculation.

Zoom with the mouse wheel, a pinch gesture, or the plus and minus keys while the map has focus. If location access is unavailable, search for a place or select a point on the map to set your starting point manually.

Browsers isolate local storage by origin. Records do not transfer automatically between the local file, development server, preview server, and deployed site. Opening the Google Maps comparison link sends your starting and destination coordinates to Google Maps.

## Place directory API and offline fallback

`GET ./api/places.json` serves a static mock response from the same origin. Each entry contains five values in order — name, local x and y coordinates in meters, category, and description. The [web build script](tools/build-web.cjs) exports the directory from the same map snapshot for development and production.

You can select campus landmarks and subway stations while the directory loads. If the request times out, the HTTP request fails, or the response contains an empty directory, invalid coordinates, or malformed data, the search panel explains the problem and switches to the offline directory. Select **Retry** to fetch the latest directory. Opening the HTML file directly uses the bundled snapshot.

The app keeps trip endpoints, search terms, and recordings in the browser. It requires no account and provides no API for writing data to a server.

## Deployment

Upload the contents of `dist/` to a static host. Preserve the relative paths of `src/`, `data/`, and `api/`. Use HTTPS for public deployments so the browser can request permission to access the device's location.

To deploy with GitHub Pages, keep this README and the [deployment workflow](.github/workflows/pages.yml) at their current paths under the repository root. Select **GitHub Actions** in the repository's Pages settings, then manually run **Publish Shortcut**. The workflow installs dependencies, runs the project checks, tests the routing logic and browser interactions, and verifies the production build. It publishes the same build once all checks pass. Use the URL in the workflow output to repeat the subway and dining walkthroughs.

## Map coverage and travel time estimates

The map covers 113.900°–113.980° E and 22.510°–22.558° N. It includes local subway services on the sections of lines 1, 2, 9, 11, 12, and 13 within those bounds.

| Component              | Default estimate                                                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Walking                | 75 meters per minute                                                                                                                |
| Subway travel          | Weekday timetable values where available. Otherwise, 550 meters per minute plus 0.45 minutes per segment between adjacent stations. |
| Station entry and exit | 2 minutes each                                                                                                                      |
| Waiting                | 3 minutes each time you board                                                                                                       |
| Walking between lines  | 3 minutes per transfer                                                                                                              |

When both endpoints are stations, the **Station-to-station** estimate runs from boarding the first train to arrival at the destination station. It includes transfers and excludes the initial wait, station entry, and station exit. You can override the defaults at the top of the [route planner](src/planner.js) through its constructor.

The estimates do not account for live schedules, operating hours, access restrictions, or congestion. Check local conditions for pedestrian restrictions, building entrances, crossings, and sun exposure that the map may miss.

### Verify or refresh the map data

The browser reads the [road network snapshot](data/map.js). Use the [SQLite database](data/shortcut.sqlite) and [schema](data/schema.sql) for offline inspection. Run `npm run check:data` to compare nodes, roads, places, station order, entrances, track geometry, and base map features.

**Back up both snapshots before refreshing the map.** Run `python tools/build.py --fetch` with Python 3.10 or later only when updating the base map. The command uses eight cached map regions in `.build/` and overwrites both snapshots. Afterward, recheck travel time estimates and the expected numbers of businesses and landmarks.

## Data sources

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The extracted, projected, and processed geographic database and snapshots are available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

Building and gate names follow the [Shenzhen University campus map](https://www.szu.edu.cn/xxgk/xydt.htm). Station order was checked against the [Shenzhen Municipal Transport Bureau's subway line directory](https://jtys.sz.gov.cn/jtzx/wycx/dtcx/dtxl/content/post_12601089.html). [TravelTime](https://app.traveltime.com/) served as a reference for travel time maps. Google Maps is available for external route comparisons.
