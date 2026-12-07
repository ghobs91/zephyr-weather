//
//  verify-widget-trust-window.swift
//  ZephyrWeather — manual verification harness (not part of any app target)
//
//  Exercises the REAL widget refresh path compiled from
//  `ios/ZephyrWeatherWidgets/WeatherData.swift` and
//  `ios/ZephyrWeatherWidgets/ZephyrWeatherFetcher.swift` against the real
//  App Group container and the real Open-Meteo API:
//
//    swiftc -O -o /tmp/verify-widget-trust-window \
//      ios/ZephyrWeatherWidgets/WeatherData.swift \
//      ios/ZephyrWeatherWidgets/ZephyrWeatherFetcher.swift \
//      scripts/verify-widget-trust-window.swift && /tmp/verify-widget-trust-window
//
//  It seeds a record the way the app would (producer "app", temperature 999)
//  and checks that a 29-minute-old record is served with no network call while
//  a 31-minute-old one triggers a real fetch that restamps it "open-meteo".
//  It writes to and then clears the `group.com.zephyrweather.shared` defaults of
//  the invoking (non-sandboxed) process, never to a device or simulator app.
//

import Foundation

var failures = 0
func check(_ label: String, _ ok: Bool, _ detail: String = "") {
    print("\(ok ? "PASS" : "FAIL")  \(label)\(detail.isEmpty ? "" : "  — \(detail)")")
    if !ok { failures += 1 }
}

let suiteName = "group.com.zephyrweather.shared"
let locationId = "r7-harness"
let manager = WeatherDataManager.shared

// 1. Pure trust-window boundary.
let now = Date()
check(
    "29 min old app record is trusted",
    ZephyrWeatherFetcher.trustsAppRecord(updatedAt: now.addingTimeInterval(-29 * 60), now: now)
)
check(
    "30 min old record is NOT trusted (strict boundary)",
    !ZephyrWeatherFetcher.trustsAppRecord(updatedAt: now.addingTimeInterval(-30 * 60), now: now)
)
check(
    "31 min old app record is NOT trusted",
    !ZephyrWeatherFetcher.trustsAppRecord(updatedAt: now.addingTimeInterval(-31 * 60), now: now)
)
check(
    "missing timestamp is NOT trusted",
    !ZephyrWeatherFetcher.trustsAppRecord(updatedAt: nil, now: now)
)

// 2. Seed the real shared container with an app-authored record.
guard let defaults = UserDefaults(suiteName: suiteName) else {
    fatalError("could not open \(suiteName)")
}
defaults.set(
    #"[{"id":"r7-harness","name":"Harness","latitude":52.52,"longitude":13.405,"timezone":"Europe/Berlin"}]"#,
    forKey: "locations"
)
defaults.set(#"{"temperatureUnit":"celsius"}"#, forKey: "settings")

func seed(ageMinutes: Double) {
    let record = WeatherData(
        producer: "app",
        current: WeatherData.CurrentWeather(
            temperature: 999,
            feelsLike: 999,
            weatherCode: "clear",
            weatherText: "Sentinel",
            humidity: 1,
            windSpeed: 1,
            isDaylight: true
        ),
        daily: [],
        hourly: [],
        locationName: "Harness",
        temperatureUnit: "celsius",
        lastUpdated: Date().addingTimeInterval(-ageMinutes * 60)
    )
    manager.saveWeatherData(record, for: locationId)
}

// 3. 29 minutes old: served from the App Group, no network.
seed(ageMinutes: 29)
var started = Date()
let served = await ZephyrWeatherFetcher.refreshWeather(for: locationId)
let servedSeconds = Date().timeIntervalSince(started)
check(
    "29 min: app record served untouched (sentinel 999 kept)",
    served?.current?.temperature == 999,
    "temperature=\(served?.current?.temperature.map { String($0) } ?? "nil") in \(String(format: "%.3f", servedSeconds))s"
)
check("29 min: producer still \"app\"", served?.producer == "app", "producer=\(served?.producer ?? "nil")")
check("29 min: no network round-trip (<0.5 s)", servedSeconds < 0.5, "\(String(format: "%.3f", servedSeconds))s")

// 4. 31 minutes old: real fetch against api.open-meteo.com.
seed(ageMinutes: 31)
started = Date()
let fetched = await ZephyrWeatherFetcher.refreshWeather(for: locationId)
let fetchedSeconds = Date().timeIntervalSince(started)
let temperature = fetched?.current?.temperature
check(
    "31 min: sentinel replaced by a real temperature",
    temperature != nil && temperature != 999,
    "temperature=\(temperature.map { String($0) } ?? "nil") in \(String(format: "%.2f", fetchedSeconds))s"
)
check(
    "31 min: temperature is plausible for Berlin",
    (temperature ?? -999) > -60 && (temperature ?? 999) < 60
)
check("31 min: producer stamped \"open-meteo\"", fetched?.producer == "open-meteo", "producer=\(fetched?.producer ?? "nil")")
check("31 min: hourly series came back", (fetched?.hourly.count ?? 0) > 0, "hourly=\(fetched?.hourly.count ?? 0)")
check(
    "31 min: record persisted with the network stamp",
    manager.loadWeatherData(for: locationId)?.producer == "open-meteo"
)

// 5. A record written just now by the network path is trusted again.
started = Date()
_ = await ZephyrWeatherFetcher.refreshWeather(for: locationId)
let repeatSeconds = Date().timeIntervalSince(started)
check(
    "fresh open-meteo record is trusted on the next call (no second fetch)",
    repeatSeconds < 0.5,
    "\(String(format: "%.3f", repeatSeconds))s"
)

defaults.removeObject(forKey: "locations")
defaults.removeObject(forKey: "settings")
defaults.removeObject(forKey: "weatherData")

print(failures == 0 ? "ALL CHECKS PASSED" : "\(failures) CHECK(S) FAILED")
exit(failures == 0 ? 0 : 1)
