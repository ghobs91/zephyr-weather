//
//  WeatherData.swift
//  ZephyrWeatherWidgets
//

import Foundation
import os.log

enum WeatherCode: String, Codable {
    case clear = "clear"
    case partlyCloudy = "partly_cloudy"
    case cloudy = "cloudy"
    case fog = "fog"
    case haze = "haze"
    case rainLight = "rain_light"
    case rain = "rain"
    case rainHeavy = "rain_heavy"
    case snowLight = "snow_light"
    case snow = "snow"
    case snowHeavy = "snow_heavy"
    case sleet = "sleet"
    case hail = "hail"
    case thunderstorm = "thunderstorm"
    case wind = "wind"
    
    var sfSymbol: String {
        switch self {
        case .clear:
            return "sun.max.fill"
        case .partlyCloudy:
            return "cloud.sun.fill"
        case .cloudy:
            return "cloud.fill"
        case .fog, .haze:
            return "cloud.fog.fill"
        case .rainLight:
            return "cloud.drizzle.fill"
        case .rain:
            return "cloud.rain.fill"
        case .rainHeavy:
            return "cloud.heavyrain.fill"
        case .snowLight, .snow:
            return "cloud.snow.fill"
        case .snowHeavy:
            return "snowflake"
        case .sleet, .hail:
            return "cloud.sleet.fill"
        case .thunderstorm:
            return "cloud.bolt.rain.fill"
        case .wind:
            return "wind"
        }
    }
}

/// Location payload shared by the app through the App Group. Coordinates are
/// optional so older payloads (id + name only) still decode.
struct SharedLocation: Codable {
    let id: String
    let name: String
    let latitude: Double?
    let longitude: Double?
    let timezone: String?
}

/// Display settings shared by the app so the widget extension can fetch and
/// format its own data in the user's unit.
struct WidgetSettings: Codable {
    let temperatureUnit: String?
}

struct WeatherData: Codable {
    /// Which writer produced this record. `"app"` means the React Native app
    /// pushed it through the App Group (authoritative, built from national
    /// services); `"open-meteo"` means the widget or the background task
    /// fetched it itself. Decodes as nil for records written by older builds.
    let producer: String?

    let current: CurrentWeather?
    let daily: [DailyForecast]
    let hourly: [HourlyForecast]
    let locationName: String?
    let temperatureUnit: String?
    let lastUpdated: Date?
    
    struct CurrentWeather: Codable {
        let temperature: Double?
        let feelsLike: Double?
        let weatherCode: String?
        let weatherText: String?
        let humidity: Double?
        let windSpeed: Double?
        let isDaylight: Bool?
    }
    
    struct DailyForecast: Codable {
        let date: Date
        let dayTemp: Double?
        let nightTemp: Double?
        let dayWeatherCode: String?
        let nightWeatherCode: String?
        let dayWeatherText: String?
        let precipProbability: Double?
    }
    
    struct HourlyForecast: Codable {
        let date: Date
        let temperature: Double?
        let weatherCode: String?
        let precipProbability: Double?
        let isDaylight: Bool?
    }
}

/// Resolves which calendar day a daily-forecast entry represents.
///
/// Daily dates reach the widget two ways: the app writes them as UTC midnight
/// of the location-local day (see `widgetManager.ts`), while
/// `ZephyrWeatherFetcher` parses Open-Meteo's wall-clock dates in the device
/// timezone. Taking the later of the two renderings yields the intended day
/// for both, so "today" filtering and weekday labels stay correct west of UTC.
enum DailyDayKey {
    private static var utc: TimeZone { TimeZone(secondsFromGMT: 0)! }

    private static func formatter(
        _ timeZone: TimeZone,
        _ format: String
    ) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = timeZone
        formatter.dateFormat = format
        return formatter
    }

    /// `yyyy-MM-dd` for the calendar day the entry represents.
    static func key(for date: Date, timeZone: TimeZone = .current) -> String {
        let utcKey = formatter(utc, "yyyy-MM-dd").string(from: date)
        let localKey = formatter(timeZone, "yyyy-MM-dd").string(from: date)
        return max(utcKey, localKey)
    }

    /// `yyyy-MM-dd` for "now" in `timeZone`.
    static func todayKey(
        timeZone: TimeZone = .current,
        now: Date = Date()
    ) -> String {
        formatter(timeZone, "yyyy-MM-dd").string(from: now)
    }

    static func isTodayOrFuture(
        _ date: Date,
        timeZone: TimeZone = .current,
        now: Date = Date()
    ) -> Bool {
        key(for: date, timeZone: timeZone) >= todayKey(timeZone: timeZone, now: now)
    }

    /// Weekday abbreviation for a `yyyy-MM-dd` key, independent of device tz.
    static func weekday(forKey key: String) -> String {
        guard let date = formatter(utc, "yyyy-MM-dd").date(from: key) else {
            return ""
        }
        return formatter(utc, "EEE").string(from: date)
    }

    static func weekday(for date: Date, timeZone: TimeZone = .current) -> String {
        weekday(forKey: key(for: date, timeZone: timeZone))
    }
}

class WeatherDataManager {
    static let shared = WeatherDataManager()
    
    private let appGroupIdentifier = "group.com.zephyrweather.shared"
    private let weatherDataKey = "weatherData"
    private let locationsKey = "locations"
    private let settingsKey = "settings"
    
    /// ISO8601 formatter that handles fractional seconds with UTC "Z" suffix
    /// from JavaScript's toISOString() (e.g. "2026-04-30T12:00:00.000Z")
    private static let iso8601WithFractionalAndZ: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'"
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        return formatter
    }()
    
    /// ISO8601 formatter that handles fractional seconds with numeric offset
    /// (e.g. "2026-04-30T12:00:00.000+0500")
    private static let iso8601WithFractionalSeconds: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSSZ"
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        return formatter
    }()
    
    /// ISO8601 formatter that handles plain seconds with UTC "Z" suffix
    /// (e.g. "2026-04-30T12:00:00Z")
    private static let iso8601PlainZ: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ss'Z'"
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        return formatter
    }()
    
    private static let iso8601Plain: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ssZ"
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        return formatter
    }()
    
    func loadWeatherData(for locationId: String? = nil) -> WeatherData? {
        guard let userDefaults = UserDefaults(suiteName: appGroupIdentifier) else {
            print("[Widget] loadWeatherData: FAILED to create UserDefaults for suite \(appGroupIdentifier)")
            return nil
        }
        print("[Widget] loadWeatherData: UserDefaults accessible, suite: \(appGroupIdentifier)")
        
        guard let jsonString = userDefaults.string(forKey: weatherDataKey) else {
            print("[Widget] loadWeatherData: NO data found for key '\(weatherDataKey)' in UserDefaults")
            return nil
        }
        print("[Widget] loadWeatherData: Found data for key '\(weatherDataKey)', length: \(jsonString.count) chars")
        
        guard let data = jsonString.data(using: .utf8) else {
            print("[Widget] loadWeatherData: FAILED to convert string to UTF-8 data")
            return nil
        }
        
        do {
            let decoder = WeatherDataManager.makeJSONDecoder()
            
            // If a location ID is provided, try to load from the map
            if let locationId = locationId {
                print("[Widget] loadWeatherData: trying map decode for locationId: \(locationId)")
                do {
                    let weatherDataMap = try decoder.decode([String: WeatherData].self, from: data)
                    print("[Widget] loadWeatherData: map decoded with \(weatherDataMap.count) entries, keys: \(weatherDataMap.keys)")
                    if let match = weatherDataMap[locationId] {
                        print("[Widget] loadWeatherData: MATCH found for locationId: \(locationId)")
                        return match
                    }
                    print("[Widget] loadWeatherData: locationId '\(locationId)' not found in map")
                    return nil
                } catch {
                    print("[Widget] loadWeatherData: map decode FAILED: \(error)")
                }
            } else {
                print("[Widget] loadWeatherData: no locationId, trying map and returning first entry")
                do {
                    let weatherDataMap = try decoder.decode([String: WeatherData].self, from: data)
                    print("[Widget] loadWeatherData: map decoded with \(weatherDataMap.count) entries, returning first")
                    if let firstEntry = weatherDataMap.values.first {
                        return firstEntry
                    }
                } catch {
                    print("[Widget] loadWeatherData: map decode FAILED: \(error)")
                }
            }
            
            // Fallback: try to decode as a single WeatherData object (backward compatibility)
            print("[Widget] loadWeatherData: trying single-object decode fallback")
            let singleResult = try decoder.decode(WeatherData.self, from: data)
            print("[Widget] loadWeatherData: single-object decode SUCCEEDED")
            return singleResult
        } catch {
            print("[Widget] loadWeatherData: DECODE ERROR: \(error)")
            if let decodingError = error as? DecodingError {
                switch decodingError {
                case .dataCorrupted(let context):
                    print("[Widget]   dataCorrupted: \(context.debugDescription), codingPath: \(context.codingPath)")
                case .keyNotFound(let key, let context):
                    print("[Widget]   keyNotFound: \(key.stringValue), codingPath: \(context.codingPath)")
                case .typeMismatch(let type, let context):
                    print("[Widget]   typeMismatch: expected \(type), codingPath: \(context.codingPath)")
                case .valueNotFound(let type, let context):
                    print("[Widget]   valueNotFound: expected \(type), codingPath: \(context.codingPath)")
                @unknown default:
                    print("[Widget]   unknown decoding error")
                }
            }
            // Print the first 500 chars of JSON for context
            let preview = String(jsonString.prefix(500))
            print("[Widget] JSON preview (first 500 chars): \(preview)")
            return nil
        }
    }

    /// Decoder that accepts the several ISO8601 shapes the app may write.
    static func makeJSONDecoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let container = try decoder.singleValueContainer()
            let dateString = try container.decode(String.self)
            if let date = weatherDate(from: dateString) {
                return date
            }
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Cannot decode date: \(dateString)")
        }
        return decoder
    }

    /// Encoder that writes ISO8601 strings with fractional seconds, matching the
    /// format the app writes so the App Group payload stays decodable.
    static func makeJSONEncoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(iso8601WithFractionalAndZ.string(from: date))
        }
        return encoder
    }

    private static func weatherDate(from string: String) -> Date? {
        if let date = iso8601WithFractionalAndZ.date(from: string) { return date }
        if let date = iso8601WithFractionalSeconds.date(from: string) { return date }
        if let date = iso8601PlainZ.date(from: string) { return date }
        if let date = iso8601Plain.date(from: string) { return date }
        return nil
    }

    /// Locations shared by the app, including coordinates for widget-side fetches.
    func loadLocations() -> [SharedLocation] {
        guard let userDefaults = UserDefaults(suiteName: appGroupIdentifier),
              let jsonString = userDefaults.string(forKey: locationsKey),
              let data = jsonString.data(using: .utf8) else {
            return []
        }
        return (try? JSONDecoder().decode([SharedLocation].self, from: data)) ?? []
    }

    /// Temperature unit the app is currently using, if shared.
    func loadTemperatureUnit() -> String? {
        guard let userDefaults = UserDefaults(suiteName: appGroupIdentifier),
              let jsonString = userDefaults.string(forKey: settingsKey),
              let data = jsonString.data(using: .utf8),
              let settings = try? JSONDecoder().decode(WidgetSettings.self, from: data) else {
            return nil
        }
        return settings.temperatureUnit
    }

    /// Merge a freshly fetched record into the App Group map, preserving the
    /// other locations' entries, so every widget keeps working from one payload.
    func saveWeatherData(_ weatherData: WeatherData, for locationId: String) {
        guard let userDefaults = UserDefaults(suiteName: appGroupIdentifier) else { return }

        var map: [String: WeatherData] = [:]
        if let jsonString = userDefaults.string(forKey: weatherDataKey),
           let data = jsonString.data(using: .utf8),
           let decoded = try? WeatherDataManager.makeJSONDecoder().decode([String: WeatherData].self, from: data) {
            map = decoded
        }
        map[locationId] = weatherData

        guard let encoded = try? WeatherDataManager.makeJSONEncoder().encode(map),
              let jsonString = String(data: encoded, encoding: .utf8) else {
            return
        }
        userDefaults.set(jsonString, forKey: weatherDataKey)
    }

    func getMockWeatherData() -> WeatherData {
        let now = Date()
        let calendar = Calendar.current
        
        let daily = (0..<7).map { dayOffset -> WeatherData.DailyForecast in
            let date = calendar.date(byAdding: .day, value: dayOffset, to: now)!
            return WeatherData.DailyForecast(
                date: date,
                dayTemp: Double.random(in: 13...24),  // Celsius (55-75°F)
                nightTemp: Double.random(in: 4...13),  // Celsius (40-55°F)
                dayWeatherCode: ["clear", "partly_cloudy", "cloudy", "rain"].randomElement()!,
                nightWeatherCode: "clear",
                dayWeatherText: ["Sunny", "Partly Cloudy", "Cloudy", "Rainy"].randomElement()!,
                precipProbability: Double.random(in: 0...50)
            )
        }
        
        let hourly = (0..<24).map { hourOffset -> WeatherData.HourlyForecast in
            let date = calendar.date(byAdding: .hour, value: hourOffset, to: now)!
            let hour = calendar.component(.hour, from: date)
            let isDaylight = hour >= 6 && hour < 20
            return WeatherData.HourlyForecast(
                date: date,
                temperature: Double.random(in: 7...21),  // Celsius (45-70°F)
                weatherCode: "clear",
                precipProbability: Double.random(in: 0...30),
                isDaylight: isDaylight
            )
        }
        
        return WeatherData(
            producer: "app",
            current: WeatherData.CurrentWeather(
                temperature: 18,  // Celsius (65°F)
                feelsLike: 17,  // Celsius (63°F)
                weatherCode: "partly_cloudy",
                weatherText: "Partly Cloudy",
                humidity: 55,
                windSpeed: 8,
                isDaylight: true
            ),
            daily: daily,
            hourly: hourly,
            locationName: "San Francisco",
            temperatureUnit: "fahrenheit",
            lastUpdated: Date()
        )
    }
}
