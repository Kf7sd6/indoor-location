#pragma once
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include "private.h"
#include "roots.h"

static String quoted(const char *text){
    String value="\"";
    while(*text){
        char ch=*text++;
        if(ch=='"' || ch=='\\') value+='\\';
        if(uint8_t(ch)>=32) value+=ch;
    }
    return value+"\"";
}
struct Report {
    char zone[81];
    int rssi;
    uint32_t timestamp;
};
static QueueHandle_t reports;
static void sender(void*) {
    configTime(0,0,"pool.ntp.org","time.google.com");
    const uint64_t chip = ESP.getEfuseMac();
    char id[24];
    snprintf(id,sizeof(id),"ESP-%012llX",(unsigned long long)chip);
    Serial.printf("TAG %s\n",id);

    for (;;) {
        Report r;
        if (!WiFi.isConnected()) {
            delay(1000);
            continue;
        }
        if (time(nullptr)<1700000000) {delay(1000);continue;}
        if (!xQueueReceive(reports,&r,pdMS_TO_TICKS(1000)) || millis()-r.timestamp>15000) continue;
        if (!strcmp(r.zone,"Коридор A1")) strcpy(r.zone,"Коридор А1");
        if (!strcmp(r.zone,"Коридор A2")) strcpy(r.zone,"Коридор А2");
        String zone=r.zone[0]?quoted(r.zone):String("null");
        String json=String("{\"id\":\"")+id+"\",\"zone\":"+zone+",\"rssi\":"+
                    (r.rssi==-128 ? String("null") : String(r.rssi))+"}";
        WiFiClientSecure tls;
        tls.setCACert(roots);
        HTTPClient http;
        http.setTimeout(15000);
        if (http.begin(tls,eventsUrl)) {
            http.addHeader("Authorization",String("Bearer ")+uploadKey);
            http.addHeader("Content-Type","application/json");
            int code=http.POST(json);
            Serial.printf("CLOUD %d %s\n",code,zone.c_str());
            http.end();
        }
        delay(4000);
    }
}
