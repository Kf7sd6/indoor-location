#include <memory>
#include <esp_partition.h>
#include <esp_rom_crc.h>
#include <Arduino.h>
#include <WiFi.h>
#include <esp_wifi.h>
#include <WebServer.h>
#include <Preferences.h>
#include <lwip/sockets.h>
#include "matcher.h"
#include "cloud.h"
#ifdef ROOM_MAP
#include "map_filter.h"
#include <mbedtls/sha256.h>
static void aliasPoint(Point &p){
    uint8_t digest[32];
    mbedtls_sha256_ret(p.mac,6,digest,0);
    memcpy(p.mac,digest,6);
}
#endif

namespace {
constexpr char ssid[] = "ESP32-Rooms";

constexpr int capacity = 24;

Tracker tracker;
Room rooms[capacity], incoming[capacity];
int roomCount = 0, expected = 0, received = 0, result = -1, found = 0;
#ifdef ROOM_MAP
roommap::Filter mapFilter;
bool useMap=false;
void checkModel(){
    mapFilter=roommap::Filter{};
    useMap=roomCount==16 && esp_rom_crc32_le(0,reinterpret_cast<const uint8_t*>(rooms),
                                            roomCount*sizeof(Room))==roommap::expectedCRC;
    Serial.println(useMap?"MODEL V2_MAP":"MODEL LEGACY");
}
#endif
uint32_t boot, seq = 0, started, completed;
bool scanning = false;
uint32_t scanStartMs;
wifi_ap_record_t records[96];
QueueHandle_t scanDone;
TaskHandle_t scanner;

#include "scan_modes.h"
String session = "0", scanSession;
WebServer web(80);
Preferences prefs;

#include "archive.h"
#include "calibration.h"
#include "page.h"
#include "replay.h"

bool decodeRoom(const String &line, Room &r) {
    if (line.length() != 1 + 2 * sizeof(Room)) return false;
    auto bytes = reinterpret_cast<uint8_t*>(&r);
    for (size_t i = 0; i < sizeof(Room); ++i) {
        char hex[] = {line[1+2*i], line[2+2*i], 0};
        if (!isxdigit(hex[0]) || !isxdigit(hex[1])) return false;
        bytes[i] = strtol(hex, nullptr, 16);
    }
    return r.name[0] && !r.name[80] && r.count >= 5 && r.count <= 16;
}

void command(const String &line) {
#ifdef ROOM_EVENTS
    if(line.startsWith("UTC ") && line.length()==14 && time(nullptr)<1700000000){
        timeval tv{line.substring(4).toInt(),0};
        if(tv.tv_sec>1700000000 && settimeofday(&tv,nullptr)==0)
            Serial.println("LINK USB_TIME");
        return;
    }
#endif
    if(line.startsWith("MODE ") && (line.length()==6 || line.length()==7) && !measuring.length() && !archive::testNext){
        int value=line.substring(5).toInt();
        if(line.substring(5)!=String(value)) return;
        if(value>=0 && value<MODE_COUNT){
            requested=Mode(value);
            Serial.printf("MODE %d\n",value);
            return;
        }
    }
    if(line=="REPLAY" && !measuring.length()){
        replayArchive();
        return;
    }
    if(line=="RAW_EXPORT"){
        if(measuring.length()||archive::testNext) Serial.println("RAW_BUSY");
        else archive::dump();
        return;
    }
    if(line=="RAW_TEST" && !measuring.length() && (!scanning || sweep==FULL || sweep==CONTROL)){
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
#ifdef ROOM_MAP
            checkModel();
#endif
            tracker=Tracker{};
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
#ifdef ROOM_EVENTS
    const bool calibrating=measuring.length() || archive::testNext;
#endif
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
    Serial.printf("],\"mode\":%d,\"sweep\":%d,\"duration\":%u,\"end\":%u,\"heap\":%u,\"minimum\":%u,\"stack\":%u}\n",
                  int(running),int(sweep),radioMs,completed,ESP.getFreeHeap(),
                  ESP.getMinFreeHeap(),unsigned(uxTaskGetStackHighWaterMark(scanner)));
    if(archive::testNext && !measuring.length()){
        archive::start();
        Serial.println(archive::append("",count)?"RAW_TEST_OK":"RAW_TEST_FAIL");
        archive::testNext=false;
    }
    collectRoom(size);
    int candidate;
#ifdef ROOM_MAP
    if(useMap){
        for(int i=0;i<size;i++)aliasPoint(scan[i]);
        int n=0;
        for(int i=0;i<size;i++){
            const auto &ap=records[i];
            if(roommap::channel(ap.primary) && strcmp((const char*)ap.ssid,hotspot)
               && strcmp((const char*)ap.ssid,ssid)) scan[n++]=scan[i];
        }
        candidate=mapFilter.infer(scan,n,completed);
    }else
#endif
    candidate=predict(rooms,roomCount,scan,size);
    if(sweep==FULL || sweep==CONTROL || sweep==BROAD) lastFull=completed;
    consecutive=candidate<0?0:candidate==lastRaw?consecutive+1:1;
    lastRaw=candidate;
#ifdef ROOM_MAP
    if(useMap) result=candidate;
    else
#endif
    result=tracker.update(candidate,completed);
    needFull=candidate<0 || candidate!=result || consecutive<2;
    Serial.printf("LOCATION %d %d\n",candidate,result);

#ifdef ROOM_EVENTS
    if (!calibrating && result>=0 && result<roomCount && candidate==result)
        reportRoom(rooms[result].name);
#endif
#ifndef ROOM_EVENTS
    publishScan();
#endif
    scanning = false;
}
}

void setup() {
    Serial.setRxBufferSize(1024);
    Serial.begin(115200);
    prefs.begin("rooms", false);
    Serial.printf("DEFAULT %d\n",int(requested));
    size_t size = prefs.getBytesLength("model1");
    if (size && size <= sizeof(rooms) && size % sizeof(Room) == 0 &&
        prefs.getBytes("model1", rooms, size) == size) roomCount = size / sizeof(Room);
#ifdef ROOM_MAP
    // Blank boards use a RAM copy. Never replace calibration in NVS.
    if(!size){
        memcpy(rooms,roommap::bundledRooms,sizeof(roommap::bundledRooms));
        roomCount=16;
    }
    checkModel();
#endif
    WiFi.persistent(false);
#ifdef ROOM_EVENTS
    WiFi.mode(WIFI_STA);
#else
    WiFi.mode(WIFI_AP_STA);
#endif
    WiFi.setSleep(false);
    WiFi.setAutoReconnect(false);
    Serial.printf("ROOMS %d\n",roomCount);
#ifdef ROOM_EVENTS
    reports=xQueueCreate(1,sizeof(Report));
    WiFi.onEvent([](WiFiEvent_t event, WiFiEventInfo_t info){
        if(event==ARDUINO_EVENT_WIFI_STA_GOT_IP) Serial.println("LINK ONLINE");
        if(event==ARDUINO_EVENT_WIFI_STA_DISCONNECTED)
            Serial.printf("LINK DOWN %d\n",info.wifi_sta_disconnected.reason);
    });
    WiFi.begin(hotspot,hotspotPassword);
    if (!reports || xTaskCreate(sender,"sender",12288,nullptr,1,nullptr)!=pdPASS)
        ESP.restart();
#else
    if (!WiFi.softAP(ssid, password)) Serial.println("AP FAILED");
    boot = esp_random();
    web.on("/", [](){web.send_P(200, "text/html; charset=utf-8", page);});
    web.on("/live",HTTP_GET,livePage);
    web.on("/status", [](){
        String body = String(roomCount) + "\n" + seq + "\n" + found + "\n"
                    + (millis()-completed)/1000 + "\n";
        if (result >= 0) body += rooms[result].name;
        web.sendHeader("Cache-Control", "no-store");
        web.send(200, "text/plain; charset=utf-8", body);
    });
#endif
    scanDone = xQueueCreate(1, sizeof(int));
    if (!scanDone || xTaskCreate(scanWorker, "scan", 6144, nullptr, 1, &scanner) != pdPASS)
        ESP.restart();
    archive::begin();
#ifndef ROOM_EVENTS
    calibrationSetup();
    web.begin();
    Serial.println(WiFi.softAPIP());
#endif
}

void loop() {
    serialInput();
#ifndef ROOM_EVENTS
    web.handleClient();
#endif
    if (scanning) {
        int count;
        if (xQueueReceive(scanDone, &count, 0) == pdTRUE) finishScan(count);
    } else if (!seq || running!=requested || millis()-started>=periodMs[running]) {
#ifdef ROOM_EVENTS
        if(!WiFi.isConnected() && millis()<12000){delay(5);return;}
        if(networkWindow() || (seq && millis()-completed<100)){delay(2);return;}
#else
        // Let the AP send the new result before leaving its channel again.
        if(seq && running==NINE && !measuring.length() &&
           millis()-completed<100 && WiFi.softAPgetStationNum()){
            delay(2);
            return;
        }
#endif
        if(running!=requested){
            running=requested;
#ifdef ROOM_MAP
            mapFilter=roommap::Filter{};
#endif
            tracker=Tracker{}; result=lastRaw=-1; consecutive=0; needFull=true;
        }
        // Never feed partial data to a calibration or the raw archive.
        sweep=running;
        if(measuring.length() || archive::testNext) sweep=FULL;
        else if(running==AUTO)
            sweep=needFull || millis()-lastFull>=12000 ? FULL : ACT45;
        else if(running==SMART)
            sweep=needFull || millis()-lastFull>=12000 ? BROAD : NINE;
        started = millis();
        scanSession = session;
        scanning = true;
        xTaskNotifyGive(scanner);
    }
    delay(2);
}
