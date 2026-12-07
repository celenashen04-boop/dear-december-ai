/* Dear December tree: Adafruit Feather HUZZAH32 (ESP32)
 *
 * Reads GET /api/tree from the Dear December site every 10 seconds.
 * Sends the site's API key (TREE_API_KEY) in the x-api-key header. A wrong or missing key gives HTTP 401.
 *
 * The site counts each of the latest 24 letters twice:
 *   - the letter's feeling (read by the site from the letter's words + photo when it is sent)
 *   - the photo's feeling (what most faces in the photo look like), when there is one
 * and sends the totals in "counts".
 *
 * Each LED glows brighter the bigger its share of those votes.
 * The top orb turns white when joy is more than half of the votes ("topWhite").
 *
 * Wiring (see feather-tree-wiring.html):
 *   LED 13 red    = joy           LED 27 green = sadness
 *   LED 33 blue   = anger         LED 22 (SCL) yellow = surprise
 *   Top RGB orb: R 14, G 32, B 15. Every LED has a 220 ohm resistor.
 *
 * Libraries: ArduinoJson v7 (Library Manager). Board package: esp32 by Espressif 3.x or newer.
 */
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

// ---- Change these ----
const char* WIFI_NAME = "your-hotspot";      // 2.4 GHz network; phone hotspot works best
const char* WIFI_PASS = "your-password";
// Local prototype (photos + AI): your Mac's IP while running `npm run dev:lan`, e.g. http://10.44.19.244:3000/api/tree
// Deployed site: https://dear-december-delta.vercel.app/api/tree (once this version + TREE_API_KEY are on Vercel)
const char* API_URL   = "http://YOUR-MAC-IP:3000/api/tree";
// Same value as TREE_API_KEY in the website's .env.local (and in Vercel's Environment Variables).
const char* API_KEY   = "700ff2506b83da2e2a354ee1b02a0654a9fe04f86a31dc46";
// -----------------------

const int PIN_JOY = 13, PIN_SADNESS = 27, PIN_ANGER = 33, PIN_SURPRISE = 22;
const int TOP_R = 14, TOP_G = 32, TOP_B = 15;
const int GLOW = 12;    // faint glow so an ornament with 0 votes isn't fully dark

void setLed(int pin, float share) { ledcWrite(pin, GLOW + (int)((255 - GLOW) * share)); }

void showTree(float joy, float sadness, float anger, float surprise, bool topWhite) {
  float total = joy + sadness + anger + surprise;
  if (total < 1) total = 1;
  setLed(PIN_JOY,      joy      / total);
  setLed(PIN_SADNESS,  sadness  / total);
  setLed(PIN_ANGER,    anger    / total);
  setLed(PIN_SURPRISE, surprise / total);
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
  bool https = strncmp(API_URL, "https", 5) == 0;
  if (https) { secure.setInsecure(); http.begin(secure, API_URL); }   // skip certificate check (fine for a class prototype)
  else       { http.begin(plain, API_URL); }
  http.setTimeout(15000);
  http.addHeader("x-api-key", API_KEY);

  int code = http.GET();
  if (code == 200) {
    // Only keep the parts the tree needs, so the 24 ornaments don't fill memory.
    JsonDocument filter;
    filter["counts"] = true;
    filter["topWhite"] = true;
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, http.getStream(), DeserializationOption::Filter(filter));
    if (err) {
      Serial.printf("JSON error: %s\n", err.c_str());
    } else if (doc["counts"].isNull()) {
      // Older site without counts (e.g. the live site before this update): fall back to nothing lit.
      Serial.println("No \"counts\" in the reply. Is API_URL pointing at the updated site?");
    } else {
      JsonObject c = doc["counts"];
      showTree(c["joy"] | 0, c["sadness"] | 0, c["anger"] | 0, c["surprise"] | 0, doc["topWhite"] | false);
    }
  } else if (code == 401) {
    Serial.println("HTTP 401: API key missing or wrong. Check API_KEY matches TREE_API_KEY on the site.");
  } else {
    Serial.printf("HTTP error %d (%s)\n", code, http.errorToString(code).c_str());
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  for (int p : {PIN_JOY, PIN_SADNESS, PIN_ANGER, PIN_SURPRISE, TOP_R, TOP_G, TOP_B})
    ledcAttach(p, 5000, 8);
  showTree(0, 0, 0, 0, false);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_NAME, WIFI_PASS);
  Serial.print("Connecting to Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
  Serial.printf(" connected! Tree IP %s\n", WiFi.localIP().toString().c_str());
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) WiFi.reconnect();
  else fetchAndShow();
  delay(10000);
}
