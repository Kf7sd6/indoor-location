#pragma once
// Only the scanner task accesses the radio. A scan's configuration is immutable
// from task notification until its result has passed through the queue.
enum Mode : uint8_t {
    CONTROL, FULL, PASS120, PASS80, ACT90, ACT45, SIX, FOUR, AUTO, ACT25, NINE, BROAD, SMART, NINE90, MODE_COUNT
};
constexpr uint32_t periodMs[]={5000,3000,0,0,0,0,0,0,0,0,0,0,0,0};
static_assert(sizeof(periodMs)/sizeof(periodMs[0])==MODE_COUNT,"mode list");
// All anchors in the supplied four profiles were seen on these nine channels.
// Reassess the list if the deployment or access point channels change.
constexpr Mode defaultMode=NINE;
Mode requested=defaultMode, running=defaultMode, sweep=FULL;
uint32_t radioMs;
bool needFull=true;
int lastRaw=-1, consecutive=0;
uint32_t lastFull=0;

// For short active scans, the Arduino wrapper has a fixed 100 ms minimum.
// Let the Arduino scan-done handler be the only consumer of driver results.
// scanDelete clears its previous completion bit before each start.
int activeSweep(uint16_t dwell) {
    wifi_scan_config_t cfg{};
    cfg.show_hidden=true;
    cfg.scan_type=WIFI_SCAN_TYPE_ACTIVE;
    cfg.scan_time.active.min=dwell/2;
    cfg.scan_time.active.max=dwell;
    if(esp_wifi_scan_start(&cfg,false)!=ESP_OK) return -2;
    uint32_t t=millis();
    int n;
    while((n=WiFi.scanComplete())<0){
        if(millis()-t>=8000){
            esp_wifi_scan_stop();
            return -2;
        }
        delay(2);
    }
    for(int i=0;i<min(n,96);++i){
        auto *ap=static_cast<wifi_ap_record_t*>(WiFi.getScanInfoByIndex(i));
        if(!ap) return -2;
        records[i]=*ap;
    }
    return n;
}
int passiveSweep(Mode mode){
    constexpr uint8_t six[]={3,4,5,6,7,11}, four[]={1,4,6,11};
    constexpr uint8_t nine[]={1,2,3,4,5,6,7,10,11};
    wifi_country_t country{};
    if(mode==BROAD && esp_wifi_get_country(&country)!=ESP_OK) return -2;
    const int rounds=mode==SIX?6:mode==FOUR?4:mode==NINE || mode==NINE90?9:
                     mode==BROAD?country.nchan:1;
    const int dwell=mode==PASS120?120:mode==PASS80?80:mode==NINE90?90:rounds>1?115:180;
    int count=0;
    for(int step=0;step<rounds;++step){
#ifdef ROOM_EVENTS
        while(networkWindow()) delay(3);
        if(exchanging) delay(55);
#endif
        uint8_t ch=mode==SIX?six[step]:mode==FOUR?four[step]:
                   mode==BROAD?country.schan+step:rounds>1?nine[step]:0;
        int n=WiFi.scanNetworks(false,true,true,dwell,ch);
        if(n<0) return n;
        for(int i=0;i<n && count<96;++i){
            auto *ap=static_cast<wifi_ap_record_t*>(WiFi.getScanInfoByIndex(i));
            if(!ap) return -2;
            if(ch){
                // An AP can be received on multiple adjacent channels.
                bool duplicate=false;
                for(int j=0;j<count;++j) if(!memcmp(records[j].bssid,ap->bssid,6)){
                    if(records[j].rssi<ap->rssi) records[j]=*ap;
                    duplicate=true;
                    break;
                }
                if(duplicate) continue;
            }
            records[count++]=*ap;
        }
        // Calibration uses full passive sweeps. Preserve all records for archive.h.
        if(!ch) return n;
    }
    return count;
}
void scanWorker(void *) {
    for(;;){
        ulTaskNotifyTake(pdTRUE,portMAX_DELAY);
        scanStartMs=millis();
        int n;
        if(sweep==ACT90 || sweep==ACT45 || sweep==ACT25){
            WiFi.scanDelete();
            n=activeSweep(sweep==ACT90?90:sweep==ACT45?45:25);
        } else n=passiveSweep(sweep);
        radioMs=millis()-scanStartMs;
        xQueueSend(scanDone,&n,portMAX_DELAY);
    }
}
