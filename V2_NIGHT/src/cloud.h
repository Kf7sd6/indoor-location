#pragma once
#ifdef ROOM_EVENTS
#include <esp_websocket_client.h>
#endif
#include <atomic>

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
#ifdef ROOM_EVENTS
struct Report { uint8_t zone; uint16_t seq; };
static QueueHandle_t reports;
static std::atomic<uint32_t> radioUntil{0},ack{0};
static std::atomic<bool> exchanging{false};
static std::atomic<int> linkState{0};
static bool networkWindow(){
    uint32_t end=radioUntil.load();
    return end && int32_t(end-millis())>0;
}

static void reportRoom(const char *zone, int section=0){
    static const char *names[]={"554","kitchen","556","hall","toilet","shower"};
    static Report current{};
    for(uint8_t i=0;i<6;i++){
        if(strcmp(zone,names[i]))continue;
        // 4 remains the generic hall for scans without a confirmed section.
        uint8_t code=(i==3 && section>=1 && section<=3)?6+section:i+1;
        if(current.zone!=code){
            current.zone=code;

            xQueueOverwrite(reports,&current);
        }
        break;
    }
}

static void onStream(void*,esp_event_base_t,int32_t event,void *arg){
    if(event==WEBSOCKET_EVENT_CONNECTED)linkState=1;
    if(event==WEBSOCKET_EVENT_DISCONNECTED || event==WEBSOCKET_EVENT_CLOSED ||
       event==WEBSOCKET_EVENT_ERROR)linkState=-1;
    if(event!=WEBSOCKET_EVENT_DATA)return;
    const auto *e=static_cast<esp_websocket_event_data_t*>(arg);
    if(e->op_code!=2 || e->data_len!=3 || e->payload_len!=3)return;
    const auto *b=reinterpret_cast<const uint8_t*>(e->data_ptr);
    ack=(uint32_t(b[0])<<16)|(b[1]<<8)|b[2];
}

static void sender(void*){
    uint32_t syncAt=0,retryAt=millis();
    char id[24],session[9];
    snprintf(id,sizeof(id),"ESP-%012llX",(unsigned long long)ESP.getEfuseMac());
    snprintf(session,sizeof(session),"%08x",unsigned(esp_random()));
    Serial.printf("TAG %s\n",id);
    const String headers=String("Authorization: Bearer ")+uploadKey+
        "\r\nX-Tag: "+id+"\r\nX-Boot: "+session+"\r\n";
    esp_websocket_client_config_t cfg{};
    cfg.uri="wss://school-presence-map.onrender.com/tracker";
    cfg.cert_pem=roots;
    cfg.headers=headers.c_str();
    cfg.disable_auto_reconnect=true;
    cfg.task_stack=8192;
    cfg.buffer_size=2048;
    cfg.ping_interval_sec=15;
    cfg.pingpong_timeout_sec=25;
    Report current{};
    uint16_t sequence=0;
    for(;;){
        if(!WiFi.isConnected()){
            if(millis()-retryAt>=8000){WiFi.reconnect();retryAt=millis();}
            delay(200);
            continue;
        }
        retryAt=millis();
        if(time(nullptr)<1700000000){
            if(!syncAt || millis()-syncAt>=8000){
                Serial.println("LINK WAIT_TIME");
                radioUntil=millis()+1800;
                configTime(0,0,"162.159.200.1","time.google.com","pool.ntp.org");
                syncAt=millis();
            }
            delay(100);
            continue;
        }
        auto ws=esp_websocket_client_init(&cfg);
        if(!ws){delay(1500);continue;}
        linkState=0;
        ack=0;
        uint32_t start=millis();
        radioUntil=start+5000;
        exchanging=true;
        Serial.println("LINK WSS CONNECT");
        if(esp_websocket_register_events(ws,WEBSOCKET_EVENT_ANY,onStream,nullptr)==ESP_OK &&
           esp_websocket_client_start(ws)==ESP_OK){
            while(!linkState && WiFi.isConnected() && millis()-start<18000)delay(10);
            radioUntil=0;
            exchanging=false;
            if(linkState==1)Serial.printf("LINK WSS OPEN %u ms\n",unsigned(millis()-start));
            bool pending=current.zone!=0;
            unsigned attempts=0;
            uint32_t sent=0;
            while(linkState==1 && WiFi.isConnected()){
                Report next;
                if(xQueueReceive(reports,&next,pdMS_TO_TICKS(15))==pdTRUE){
                    current.zone=next.zone;
                    current.seq=++sequence;
                    pending=true;
                    attempts=0;
                }
                // Refresh the last confirmed zone even when scans are inconclusive.
                if(!pending && current.zone && millis()-sent>=10000){
                    current.seq=++sequence;
                    pending=true;
                    attempts=0;
                }
                if(!pending)continue;
                uint32_t token=(uint32_t(current.zone)<<16)|current.seq;
                if(attempts && ack==token){
                    Serial.printf("CLOUD ACK %u %u %u ms\n",current.zone,current.seq,unsigned(millis()-sent));
                    pending=false;
                    radioUntil=0;
                    exchanging=false;
                    continue;
                }
                if(attempts && millis()-sent<2200)continue;
                if(attempts>=3)break;
                const uint8_t frame[]={current.zone,uint8_t(current.seq>>8),uint8_t(current.seq)};
                sent=millis();
                radioUntil=sent+850;
                exchanging=true;
                ++attempts;
                Serial.printf("LINK SEND %u %u try=%u\n",current.zone,current.seq,attempts);
                if(esp_websocket_client_send_bin(ws,reinterpret_cast<const char*>(frame),3,pdMS_TO_TICKS(1000))!=3)break;
            }
        }
        exchanging=false;
        radioUntil=0;
        Serial.println("LINK WSS RETRY");
        esp_websocket_client_destroy(ws);
        delay(1200);
    }
}
#endif
