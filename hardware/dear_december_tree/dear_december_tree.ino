/* Dear December tree: Adafruit Feather ESP32 V2
 *
 * Reads GET /api/tree from the Dear December site every 15 seconds.
 * Tree API key is supplied through local wifi_secrets.h.
 * Standalone operation: USB wall power, configured Wi-Fi, and the live site.
 * No computer, local server, or open Serial Monitor is required after uploading.
 *
 * The site counts the latest 24 letters:
 *   - one vote for each detected letter feeling (words + photo)
 *   - the photo's feeling (what most faces in the photo look like), when there is one
 * and sends the totals in "counts".
 *
 * Each LED glows brighter the bigger its share of those votes.
 * The top orb is white when red + yellow are over 50% of the votes.
 * The website simulation overrides the same API counts until Back to live is pressed.
 *
 * Wiring (see hardware/feather-tree-wiring-current-board.html):
 *   LED 32 joy (red)   LED 13 sadness (blue)
 *   LED 27 anger (green)   LED 15 surprise (yellow)
 *   Physical SCL header: GPIO 20 on Feather ESP32 V2; GPIO 22 on original HUZZAH32.
 *   Top star: R 33, G 14, B SCL/20. Verified with individual channel tests.
 *   Every LED channel needs its own series resistor.
 *
 * Libraries: ArduinoJson v7. Board package: esp32 by Espressif 3.3.12.
 * Select "Adafruit Feather ESP32 V2" for the connected ESP32-PICO-V3-02 board.
 */
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <time.h>
#include <sys/time.h>
#include <esp_wifi.h>
#include <esp_eap_client.h>
#include <esp_sntp.h>
#include <esp_idf_version.h>
#if __has_include("wifi_secrets.h")
#include "wifi_secrets.h"
#else
#define DD_WIFI_SSID ""
#define DD_WIFI_PASSWORD ""
#endif
#ifndef DD_WIFI_ENTERPRISE
#define DD_WIFI_ENTERPRISE 0
#endif
#ifndef DD_EAP_USERNAME
#define DD_EAP_USERNAME ""
#endif
#ifndef DD_TREE_API_KEY
#define DD_TREE_API_KEY ""
#endif
#if DD_WIFI_ENTERPRISE
#if ESP_IDF_VERSION < ESP_IDF_VERSION_VAL(5, 5, 0)
#error "For secure eduroam, install esp32 by Espressif Systems 3.3.12 in Boards Manager."
#endif
#include "eduroam_server_cert.h"
#endif

static_assert(SCL == 20, "Select Adafruit Feather ESP32 V2 as the board.");

// Configure eduroam or a personal network using the local wifi_secrets.h.
// The same 2.4 GHz network/hotspot must be available at the showcase.
// Live website: letters, photo votes, and AI suggestions. No Mac server is needed.
const char* API_URL   = "https://dear-december-ai.vercel.app/api/tree";

bool wifiConfigured = false;
bool wifiConnectionAnnounced = false;
volatile bool networkTimeSynced = false;
unsigned long lastWifiRetry = 0;
unsigned long lastApiPoll = 0;
const unsigned long WIFI_RETRY_MS = 30000;
const unsigned long API_POLL_MS = 15000;   // the site caches the feed for 15 s, so polling faster shows nothing new and uses up the free tier

// GTS Root R1: the trust anchor for the site's current Google Trust Services TLS chain.
// Source: https://pki.goog/repo/certs/gtsr1.pem (valid until 2036-06-22).
// Keep certificate verification enabled; update this root if the site's CA changes.
const char ROOT_CA[] PROGMEM = R"PEM(-----BEGIN CERTIFICATE-----
MIIFVzCCAz+gAwIBAgINAgPlk28xsBNJiGuiFzANBgkqhkiG9w0BAQwFADBHMQsw
CQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEU
MBIGA1UEAxMLR1RTIFJvb3QgUjEwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAw
MDAwWjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZp
Y2VzIExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjEwggIiMA0GCSqGSIb3DQEBAQUA
A4ICDwAwggIKAoICAQC2EQKLHuOhd5s73L+UPreVp0A8of2C+X0yBoJx9vaMf/vo
27xqLpeXo4xL+Sv2sfnOhB2x+cWX3u+58qPpvBKJXqeqUqv4IyfLpLGcY9vXmX7w
Cl7raKb0xlpHDU0QM+NOsROjyBhsS+z8CZDfnWQpJSMHobTSPS5g4M/SCYe7zUjw
TcLCeoiKu7rPWRnWr4+wB7CeMfGCwcDfLqZtbBkOtdh+JhpFAz2weaSUKK0Pfybl
qAj+lug8aJRT7oM6iCsVlgmy4HqMLnXWnOunVmSPlk9orj2XwoSPwLxAwAtcvfaH
szVsrBhQf4TgTM2S0yDpM7xSma8ytSmzJSq0SPly4cpk9+aCEI3oncKKiPo4Zor8
Y/kB+Xj9e1x3+naH+uzfsQ55lVe0vSbv1gHR6xYKu44LtcXFilWr06zqkUspzBmk
MiVOKvFlRNACzqrOSbTqn3yDsEB750Orp2yjj32JgfpMpf/VjsPOS+C12LOORc92
wO1AK/1TD7Cn1TsNsYqiA94xrcx36m97PtbfkSIS5r762DL8EGMUUXLeXdYWk70p
aDPvOmbsB4om3xPXV2V4J95eSRQAogB/mqghtqmxlbCluQ0WEdrHbEg8QOB+DVrN
VjzRlwW5y0vtOUucxD/SVRNuJLDWcfr0wbrM7Rv1/oFB2ACYPTrIrnqYNxgFlQID
AQABo0IwQDAOBgNVHQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4E
FgQU5K8rJnEaK0gnhS9SZizv8IkTcT4wDQYJKoZIhvcNAQEMBQADggIBAJ+qQibb
C5u+/x6Wki4+omVKapi6Ist9wTrYggoGxval3sBOh2Z5ofmmWJyq+bXmYOfg6LEe
QkEzCzc9zolwFcq1JKjPa7XSQCGYzyI0zzvFIoTgxQ6KfF2I5DUkzps+GlQebtuy
h6f88/qBVRRiClmpIgUxPoLW7ttXNLwzldMXG+gnoot7TiYaelpkttGsN/H9oPM4
7HLwEXWdyzRSjeZ2axfG34arJ45JK3VmgRAhpuo+9K4l/3wV3s6MJT/KYnAK9y8J
ZgfIPxz88NtFMN9iiMG1D53Dn0reWVlHxYciNuaCp+0KueIHoI17eko8cdLiA6Ef
MgfdG+RCzgwARWGAtQsgWSl4vflVy2PFPEz0tv/bal8xa5meLMFrUKTX5hgUvYU/
Z6tGn6D/Qqc6f1zLXbBwHSs09dR2CQzreExZBfMzQsNhFRAbd03OIozUhfJFfbdT
6u9AWpQKXCBfTkBdYiJ23//OYb2MI3jSNwLgjt7RETeJ9r/tSQdirpLsQBqvFAnZ
0E6yove+7u7Y/9waLd64NnHi/Hm3lCXRSHNboTXns5lndcEZOitHTtNCjv0xyBZm
2tIMPNuzjsmhDYAPexZ3FL//2wmUspO8IFgV6dtxQ/PeEMMA3KgqlbbC1j+Qa3bb
bP6MvPJwNQzcmRk13NfIRmPVNnGuV/u3gm3c
-----END CERTIFICATE-----
)PEM";

const int PIN_JOY = 32, PIN_SADNESS = 13, PIN_ANGER = 27, PIN_SURPRISE = 15;
// Verified individually on the physical tree, 2026-12-07.
const int TOP_R = 33, TOP_G = 14, TOP_B = SCL;
const int GLOW = 12;    // faint glow so an ornament with 0 votes isn't fully dark

void setLed(int pin, float share) { ledcWrite(pin, GLOW + (int)((255 - GLOW) * share)); }

void showTree(float joy, float sadness, float anger, float surprise, bool topWhite) {
  float total = joy + sadness + anger + surprise;
  topWhite = total > 0 && (joy + surprise) / total > 0.5f;
  if (total < 1) total = 1;
  setLed(PIN_JOY,   joy   / total);
  setLed(PIN_SADNESS, sadness / total);
  setLed(PIN_ANGER, anger / total);
  setLed(PIN_SURPRISE,  surprise  / total);
  ledcWrite(TOP_R, topWhite ? 60  : 0);   // red runs lower so the mix looks white
  ledcWrite(TOP_G, topWhite ? 255 : 0);
  ledcWrite(TOP_B, topWhite ? 255 : 0);
  Serial.printf("joy %.0f  sadness %.0f  anger %.0f  surprise %.0f  top %s\n",
                joy, sadness, anger, surprise, topWhite ? "WHITE" : "off");
}

void fetchAndShow() {
  HTTPClient http;
  WiFiClient plain;
  WiFiClientSecure secure;
  bool https = strncmp(API_URL, "https://", 8) == 0;
  if (https && !networkTimeSynced) {
    Serial.println("Waiting for network time before verifying HTTPS; keeping the previous lights.");
    return;
  }
  secure.setCACert(ROOT_CA);
  bool started = https ? http.begin(secure, API_URL) : http.begin(plain, API_URL);
  if (!started) {
    Serial.println("Could not open API_URL; keeping the previous lights.");
    return;
  }
  // getStream() bypasses HTTPClient's chunk decoder. HTTP 1.0 requests an unchunked body.
  http.useHTTP10(true);
  http.setConnectTimeout(10000);
  http.setTimeout(15000);
  const char* responseHeaders[] = {"Content-Type"};
  http.collectHeaders(responseHeaders, 1);
  http.addHeader("Accept", "application/json");
  if (DD_TREE_API_KEY[0] != '\0') http.addHeader("x-api-key", DD_TREE_API_KEY);

  int code = http.GET();
  if (code == 200) {
    if (!http.header("Content-Type").startsWith("application/json")) {
      Serial.println("The API returned a web page, not JSON. Check API_URL and Vercel protection; keeping the previous lights.");
      http.end();
      return;
    }
    // Only keep the parts the tree needs, so the 24 ornaments don't fill memory.
    JsonDocument filter;
    filter["counts"] = true;
    filter["topWhite"] = true;
    filter["mode"] = true;
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, http.getStream(), DeserializationOption::Filter(filter));
    if (err) {
      Serial.printf("JSON error: %s; keeping the previous lights.\n", err.c_str());
    } else if (!doc["counts"].is<JsonObject>() || !doc["topWhite"].is<bool>()) {
      Serial.println("Missing counts or topWhite. Check that the updated site is deployed; keeping the previous lights.");
    } else {
      JsonObject c = doc["counts"];
      bool valid = true;
      for (const char* feeling : {"joy", "sadness", "anger", "surprise"}) {
        if (!c[feeling].is<int>() || c[feeling].as<int>() < 0) valid = false;
      }
      if (valid) {
        Serial.printf("API OK (HTTP 200), %s: ", doc["mode"] | "live");
        showTree(c["joy"].as<int>(), c["sadness"].as<int>(), c["anger"].as<int>(), c["surprise"].as<int>(), doc["topWhite"].as<bool>());
      } else {
        Serial.println("Invalid feeling counts; keeping the previous lights.");
      }
    }
  } else if (code == 401 || code == 403 || (code >= 300 && code < 400)) {
    Serial.printf("HTTP %d: the tree needs the public API, without a Vercel login or redirect; keeping the previous lights.\n", code);
  } else if (code > 0) {
    Serial.printf("API returned HTTP %d; keeping the previous lights and retrying in 10 seconds.\n", code);
  } else {
    Serial.printf("Connection error %d (%s). Check Wi-Fi, network time, and the TLS certificate; keeping the previous lights.\n", code, http.errorToString(code).c_str());
  }
  http.end();
}

// A wall-powered ESP32 has no battery-backed clock. Seed it from the build date
// for EAP certificate checks, then obtain network time before accessing HTTPS.
void seedClockFromBuild() {
  struct tm built = {};
  char month[4] = {};
  int year = 0;
  sscanf(__DATE__, "%3s %d %d", month, &built.tm_mday, &year);
  const char* months = "JanFebMarAprMayJunJulAugSepOctNovDec";
  const char* found = strstr(months, month);
  if (!found) return;
  built.tm_mon = (found - months) / 3;
  built.tm_year = year - 1900;
  sscanf(__TIME__, "%d:%d:%d", &built.tm_hour, &built.tm_min, &built.tm_sec);
  const time_t compiledAt = mktime(&built);
  if (time(nullptr) < compiledAt) {
    struct timeval initial = {compiledAt, 0};
    settimeofday(&initial, nullptr);
  }
}

bool checkEap(esp_err_t result) {
  if (result == ESP_OK) return true;
  Serial.printf("Eduroam setup error: %s. No connection attempted.\n", esp_err_to_name(result));
  return false;
}

void setupWifi() {
  const bool registerNetwork = DD_WIFI_SSID[0] != '\0';
  // Enterprise credentials must be reapplied from the local compiled settings
  // at EVERY boot; the SDK's saved SSID alone cannot restore an eduroam login.
  WiFi.persistent(registerNetwork && !DD_WIFI_ENTERPRISE);
  if (!WiFi.mode(WIFI_STA)) {
    Serial.println("Could not initialize Wi-Fi.");
    return;
  }
  WiFi.setAutoReconnect(true);
  WiFi.onEvent([](WiFiEvent_t event, WiFiEventInfo_t info) {
    Serial.printf("Wi-Fi disconnected (reason %u).\n", info.wifi_sta_disconnected.reason);
  }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
#if DD_WIFI_ENTERPRISE
  if (!registerNetwork || DD_EAP_USERNAME[0] == '\0' || DD_WIFI_PASSWORD[0] == '\0') {
    Serial.println("EDUROAM_SETTINGS_REQUIRED: fill in username and Wi-Fi key in wifi_secrets.h, save, and upload.");
    return;
  }
  seedClockFromBuild();
  // Check every security-setting result before initiating authentication.
  if (!checkEap(esp_eap_client_use_default_cert_bundle(false)) ||
      !checkEap(esp_eap_client_set_eap_methods(ESP_EAP_TYPE_PEAP)) ||
      !checkEap(esp_eap_client_set_ca_cert((const unsigned char*)EDUROAM_ROOT_CA, sizeof(EDUROAM_ROOT_CA))) ||
      !checkEap(esp_eap_client_set_domain_name(EDUROAM_SERVER_NAME)) ||
      !checkEap(esp_eap_client_set_disable_time_check(false)) ||
      !checkEap(esp_eap_client_set_identity((const unsigned char*)DD_EAP_USERNAME, strlen(DD_EAP_USERNAME))) ||
      !checkEap(esp_eap_client_set_username((const unsigned char*)DD_EAP_USERNAME, strlen(DD_EAP_USERNAME))) ||
      !checkEap(esp_eap_client_set_password((const unsigned char*)DD_WIFI_PASSWORD, strlen(DD_WIFI_PASSWORD))) ||
      !checkEap(esp_wifi_sta_enterprise_enable())) return;
  Serial.println("Connecting to eduroam with verified Berkeley server authentication...");
  WiFi.begin(DD_WIFI_SSID);
  wifiConfigured = true;
#else
  wifi_config_t saved = {};
  const bool hasSaved = esp_wifi_get_config(WIFI_IF_STA, &saved) == ESP_OK && saved.sta.ssid[0] != 0;
  const bool savedEduroam = strcmp((const char*)saved.sta.ssid, "eduroam") == 0;
  memset(&saved, 0, sizeof(saved));
  if (strcmp(DD_WIFI_SSID, "eduroam") == 0 || (!registerNetwork && savedEduroam)) {
    Serial.println("Eduroam requires DD_WIFI_ENTERPRISE 1 and your Wi-Fi ID/key in wifi_secrets.h.");
    return;
  }
  if (registerNetwork) {
    Serial.println("Connecting with local Wi-Fi settings for standalone use...");
    WiFi.begin(DD_WIFI_SSID, DD_WIFI_PASSWORD);
    wifiConfigured = true;
  } else if (hasSaved) {
    Serial.println("Connecting with the ESP32's saved Wi-Fi profile...");
    WiFi.begin();
    wifiConfigured = true;
  } else {
    Serial.println("NO_SAVED_WIFI: configure a network in wifi_secrets.h, save, and upload.");
  }
#endif
}

void setup() {
  Serial.begin(115200);
  // Never wait for a USB serial connection: this must boot from a wall adapter.
  for (int p : {PIN_JOY, PIN_SADNESS, PIN_ANGER, PIN_SURPRISE, TOP_R, TOP_G, TOP_B}) {
    pinMode(p, OUTPUT);
    digitalWrite(p, LOW);
    if (!ledcAttach(p, 5000, 8)) {
      Serial.printf("PWM setup failed for GPIO%d. Check the selected board.\n", p);
      while (true) delay(1000);
    }
    ledcWrite(p, 0);
  }
  showTree(0, 0, 0, 0, false);

  sntp_set_time_sync_notification_cb([](struct timeval*) { networkTimeSynced = true; });
  setupWifi();
  lastWifiRetry = millis();
}

void loop() {
  const unsigned long now = millis();
  if (WiFi.status() != WL_CONNECTED) {
    if (wifiConnectionAnnounced) {
      Serial.println("Wi-Fi disconnected; preserving the lights and reconnecting automatically.");
      wifiConnectionAnnounced = false;
    }
    if (now - lastWifiRetry >= WIFI_RETRY_MS) {
      lastWifiRetry = now;
      if (wifiConfigured) {
        Serial.printf("Wi-Fi not connected (status %d); retrying.\n", WiFi.status());
        WiFi.reconnect();
      } else {
        Serial.println("Wi-Fi setup incomplete. Check the startup message, update wifi_secrets.h, and upload.");
      }
    }
    delay(50);
    return;
  }
  if (!wifiConnectionAnnounced) {
    wifiConnectionAnnounced = true;
    Serial.println("Wi-Fi connected. The tree can run without a computer.");
    networkTimeSynced = false;
    configTime(0, 0, "pool.ntp.org", "time.nist.gov");
    Serial.println("Synchronizing network time for verified HTTPS...");
    lastApiPoll = now - API_POLL_MS;
  }
  if (now - lastApiPoll >= API_POLL_MS) {
    lastApiPoll = now;
    fetchAndShow();
  }
  delay(50);
}
