#include <memory>
#include <esp_partition.h>
#include <esp_rom_crc.h>
#include <Arduino.h>
#include <WiFi.h>
#include <esp_wifi.h>
#include <WebServer.h>
#include <Preferences.h>
#include "matcher.h"
#include "cloud.h"

namespace {
constexpr char ssid[] = "ESP32-Rooms";
constexpr int capacity = 24;
constexpr uint32_t period = 5000;
Room rooms[capacity], incoming[capacity];
int roomCount = 0, expected = 0, received = 0, result = -1, found = 0;
uint32_t boot, seq = 0, started, completed;
bool scanning = false;
uint32_t scanStartMs;
wifi_ap_record_t records[96];
QueueHandle_t scanDone;
TaskHandle_t scanner;

void scanWorker(void *) {
    for (;;) {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        // Keep connection attempts and radio scans on the same worker.
        static uint32_t lastTry = 0;
        if (hotspot[0] && !WiFi.softAPgetStationNum() && !WiFi.isConnected() &&
            (!lastTry || millis()-lastTry >= 25000)) {
            lastTry = millis();
            WiFi.begin(hotspot, hotspotPassword);
            while (!WiFi.isConnected() && millis()-lastTry < 10000) delay(100);
            if (!WiFi.isConnected()) {
                Serial.printf("WIFI failed status=%d\n", WiFi.status());
                WiFi.disconnect(false, false);
                delay(250);
            } else {
                Serial.printf("WIFI connected RSSI=%d\n", WiFi.RSSI());
            }
        }
        // Arduino owns the result array until the next worker notification.
        scanStartMs=millis();
        int n=WiFi.scanNetworks(false,true,true,180);
        for(int i=0;i<min(n,96);++i)
            records[i]=*static_cast<wifi_ap_record_t*>(WiFi.getScanInfoByIndex(i));
        xQueueSend(scanDone, &n, portMAX_DELAY);
    }
}
String session = "0", scanSession;
WebServer web(80);
Preferences prefs;

#include "archive.h"
#include "calibration.h"
#include "page.h"

bool decodeRoom(const String &line, Room &r) {
    if (line.length() != 1 + 2 * sizeof(Room)) return false;
    auto bytes = reinterpret_cast<uint8_t*>(&r);
    for (size_t i = 0; i < sizeof(Room); ++i) {
        char hex[] = {line[1+2*i], line[2+2*i], 0};
        if (!isxdigit(hex[0]) || !isxdigit(hex[1])) return false;
        bytes[i] = strtol(hex, nullptr, 16);
    }
    return r.name[0] && !r.name[80] && r.count >= 3 && r.count <= 16;
}

void command(const String &line) {
    if(line=="RAW_EXPORT"){
        if(measuring.length()||archive::testNext) Serial.println("RAW_BUSY");
        else archive::dump();
        return;
    }
    if(line=="RAW_TEST" && !measuring.length()){
        archive::testNext=true;
        Serial.println("RAW_ARMED");
        return;
    }
    if (line.startsWith("S ") && (line.length() == 34 || line == "S 0")) {
        for (size_t i=2; i<line.length(); ++i) if (!isxdigit(line[i])) return;
        session = line.substring(2);
        return;
    }
    if (line.startsWith("BEGIN ")) {
        expected = line.substring(6).toInt();
        received = 0;
        if (expected >= 2 && expected <= capacity) { Serial.println("READY"); return; }
    } else if (line.startsWith("R") && received < expected && received < capacity
               && decodeRoom(line, incoming[received])) {
        Serial.printf("ROW %d\n", ++received);
        return;
    } else if (line == "END" && received >= 2 && received == expected) {
        size_t size = received * sizeof(Room);
        if (prefs.putBytes("model1", incoming, size) == size) {
            memcpy(rooms, incoming, size);
            roomCount = received;
            result = -1;
            expected = 0;
            Serial.println("SAVED");
            return;
        }
    }
    expected = 0;
    Serial.println("ERROR");
}

void serialInput() {
    static String line;
    while (Serial.available()) {
        char c = Serial.read();
        if (c == '\n') {
            command(line);
            line = "";
        } else if (c != '\r' && line.length() < 400) line += c;
    }
}

void finishScan(int count) {
    found = count;
    completed = millis();
    Point scan[96];
    int size = constrain(count, 0, 96);
    Serial.printf("{\"session\":\"%s\",\"boot\":%u,\"seq\":%u,\"ms\":%u,\"found\":%d,\"points\":[",
                  scanSession.c_str(), boot, ++seq, started, count);
    for (int i=0; i<size; ++i) {
        const auto &ap = records[i];
        memcpy(scan[i].mac, ap.bssid, 6);
        scan[i].dbm = ap.rssi;
        Serial.printf("%s[\"" MACSTR "\",%d,%d]", i ? "," : "", MAC2STR(ap.bssid),
                      int(ap.rssi), int(ap.primary));
    }
    Serial.println("]}");
    if(archive::testNext && !measuring.length()){
        archive::start();
        Serial.println(archive::append("",count)?"RAW_TEST_OK":"RAW_TEST_FAIL");
        archive::testNext=false;
    }
    collectRoom(size);
    result = predict(rooms, roomCount, scan, size);

    if (reports) {
        Report report = {"", -128, millis()};
        if (result >= 0) {
            const Room &room = rooms[result];
            strlcpy(report.zone, room.name, sizeof(report.zone));
            for (int j=0; j<room.count; ++j)
                for (int i=0; i<size; ++i)
                    if (!memcmp(room.points[j].mac,scan[i].mac,6) && scan[i].dbm > report.rssi)
                        report.rssi=scan[i].dbm;
        }
        xQueueOverwrite(reports,&report);
    }
    scanning = false;
}
}

void setup() {
    Serial.setRxBufferSize(1024);
    Serial.begin(115200);
    prefs.begin("rooms", false);
    size_t size = prefs.getBytesLength("model1");
    if (size && size <= sizeof(rooms) && size % sizeof(Room) == 0 &&
        prefs.getBytes("model1", rooms, size) == size) roomCount = size / sizeof(Room);
    WiFi.persistent(false);
    WiFi.mode(WIFI_AP_STA);
    WiFi.setSleep(false);
    WiFi.setAutoReconnect(false);
    Serial.printf("ROOMS %d\n",roomCount);
    if (!WiFi.softAP(ssid, password)) Serial.println("AP FAILED");
    boot = esp_random();
    web.on("/", [](){web.send_P(200, "text/html; charset=utf-8", page);});
    web.on("/status", [](){
        String body = String(roomCount) + "\n" + seq + "\n" + found + "\n"
                    + (millis()-completed)/1000 + "\n";
        if (result >= 0) body += rooms[result].name;
        web.sendHeader("Cache-Control", "no-store");
        web.send(200, "text/plain; charset=utf-8", body);
    });
    scanDone = xQueueCreate(1, sizeof(int));
    if (!scanDone || xTaskCreate(scanWorker, "scan", 4096, nullptr, 1, &scanner) != pdPASS)
        ESP.restart();
    archive::begin();
    calibrationSetup();
    web.begin();
    if (hotspot[0]) {
        reports = xQueueCreate(1,sizeof(Report));
        if (!reports || xTaskCreate(sender,"cloud",12288,nullptr,1,nullptr)!=pdPASS)
            Serial.println("CLOUD startup failed");
    }
    Serial.println(WiFi.softAPIP());
}

void loop() {
    serialInput();
    web.handleClient();
    if (scanning) {
        int count;
        if (xQueueReceive(scanDone, &count, 0) == pdTRUE) finishScan(count);
    } else if (!seq || millis() - started >= period) {
        started = millis();
        scanSession = session;
        scanning = true;
        xTaskNotifyGive(scanner);
    }
    delay(2);
}
