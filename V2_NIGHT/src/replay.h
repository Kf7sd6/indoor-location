#pragma once
// USB-only, read-only replay. Separate state, no cloud or live location updates.
void replayArchive(){
    using namespace archive;
    if(!part) return;
    Tracker test;
#ifdef ROOM_MAP
    roommap::Filter replayFilter;
#endif
    uint32_t prevBoot=0;
    uint8_t bytes[1024];
    Point points[96];
    for(uint32_t pos=0;pos<tail;){
        Header h;
        if(esp_partition_read(part,pos,&h,sizeof(h))!=ESP_OK) return;
        if(memcmp(h.magic,"RSC1",4) || h.length>sizeof(bytes) ||
           h.length!=sizeof(h)+sizeof(Reading)*max(0,h.found) || pos+h.length>tail){
            pos+=pageSize;
            continue;
        }
        if(esp_partition_read(part,pos,bytes,h.length)!=ESP_OK) return;
        pos+=alignPage(h.length);
        if(!h.room[0] || esp_rom_crc32_le(0,bytes+12,h.length-12)!=h.crc) continue;
        if(h.bootId!=prevBoot){
            test=Tracker{};
#ifdef ROOM_MAP
            replayFilter=roommap::Filter{};
#endif
        }
        prevBoot=h.bootId;
        auto *p=reinterpret_cast<Reading*>(bytes+sizeof(h));
        int size=0;
        for(int i=0;i<min(96,h.found);++i){
#ifdef ROOM_MAP
            if(useMap && ((p[i].flags&3) || !roommap::channel(p[i].channel)))continue;
#endif
            memcpy(points[size].mac,p[i].mac,6);
            points[size++].dbm=p[i].rssi;
        }
        int raw,active;
#ifdef ROOM_MAP
        if(useMap){
            active=raw=replayFilter.infer(points,size,h.endMs);
            Serial.printf("REPLAY_SECTION %d\n",replayFilter.section);
        }
        else
#endif
        {
            raw=predict(rooms,roomCount,points,size);
            active=test.update(raw,h.endMs);
        }
        Serial.printf("REPLAY %u %s %s\n",h.scanId,raw<0?"?":rooms[raw].name,
                      active<0?"?":rooms[active].name);
        delay(1);
    }
    Serial.println("REPLAY_END");
}
