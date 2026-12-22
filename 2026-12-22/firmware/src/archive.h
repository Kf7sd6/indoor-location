#pragma once
// Append only. Never format, erase or wrap. One CRC-protected frame per scan.
// See ../export_scans.py for the matching on-disk schema.
namespace archive {
struct __attribute__((packed)) Header {
    char magic[4];
    uint32_t length, crc, bootId, series, ordinal, scanId, startMs, endMs, utc;
    int32_t found;
    char room[81];
};
struct __attribute__((packed)) Reading {
    uint8_t mac[6];
    int8_t rssi;
    uint8_t channel, flags;
};
static_assert(sizeof(Header)==125 && sizeof(Reading)==9,"Archive layout");
constexpr uint32_t pageSize=256;
const esp_partition_t *part;
uint32_t tail, total, series, ordinal;
bool writable, testNext;
uint32_t remaining(){return writable ? part->size-tail : 0;}
uint32_t alignPage(uint32_t v){return (v+pageSize-1)&~(pageSize-1);}
void begin(){
    part=esp_partition_find_first(ESP_PARTITION_TYPE_DATA,ESP_PARTITION_SUBTYPE_DATA_SPIFFS,"spiffs");
    if(!part || part->address!=0x290000 || part->size!=0x160000) return;
    uint8_t buf[pageSize];
    for(uint32_t pos=0;pos<part->size;pos+=pageSize){
        if(esp_partition_read(part,pos,buf,sizeof(buf))!=ESP_OK) return;
        bool blank=true;
        for(auto b:buf) if(b!=255){blank=false;break;}
        if(blank) continue;
        tail=pos+pageSize;
        if(!memcmp(buf,"RSC1",4)) total++;
    }
    writable=true;
    Serial.printf("ARCHIVE %u %u\n",total,remaining());
}
void start(){series=esp_random();ordinal=0;}
bool append(const String &room,int count){
    const uint32_t len=sizeof(Header)+sizeof(Reading)*max(count,0);
    if(remaining()<alignPage(len)) return false;
    std::unique_ptr<uint8_t[]> mem(new(std::nothrow) uint8_t[len]());
    if(!mem) return false;
    auto *h=reinterpret_cast<Header*>(mem.get());
    memcpy(h->magic,"RSC1",4);
    h->length=len;h->bootId=boot;h->series=series;h->ordinal=ordinal+1;
    h->scanId=seq;h->startMs=scanStartMs;h->endMs=completed;h->found=count;
    time_t now=time(nullptr);
    if(now>1700000000) h->utc=now;
    strlcpy(h->room,room.c_str(),sizeof(h->room));
    auto *pt=reinterpret_cast<Reading*>(mem.get()+sizeof(Header));
    for(int i=0;i<count;++i){
        auto *ap=static_cast<wifi_ap_record_t*>(WiFi.getScanInfoByIndex(i));
        if(!ap) return false;
        memcpy(pt[i].mac,ap->bssid,6);
        pt[i].rssi=ap->rssi;pt[i].channel=ap->primary;
        pt[i].flags=!strcmp((char*)ap->ssid,hotspot)?1:!strcmp((char*)ap->ssid,ssid)?2:0;
    }
    h->crc=esp_rom_crc32_le(0,mem.get()+12,len-12);
    // Write the identifying bytes last. An interrupted frame cannot replace an older one.
    uint8_t check[pageSize];
    writable=false;
    if(esp_partition_write(part,tail+4,mem.get()+4,len-4)!=ESP_OK ||
       esp_partition_write(part,tail,mem.get(),4)!=ESP_OK) return false;
    for(uint32_t off=0;off<len;off+=pageSize){
        size_t n=min(pageSize,len-off);
        if(esp_partition_read(part,tail+off,check,n)!=ESP_OK || memcmp(check,mem.get()+off,n)) return false;
    }
    tail+=alignPage(len);total++;ordinal++;writable=true;
    return true;
}
void dump(){
    if(!part){Serial.println("RAW_ERROR");return;}
    Serial.printf("RAW_BEGIN %u\n",tail);
    uint8_t buf[512];
    uint32_t crc=0;
    for(uint32_t i=0;i<tail;i+=sizeof(buf)){
        size_t n=min(uint32_t(sizeof(buf)),tail-i);
        if(esp_partition_read(part,i,buf,n)!=ESP_OK) return;
        crc=esp_rom_crc32_le(crc,buf,n);
        Serial.write(buf,n);
        delay(1);
    }
    Serial.printf("RAW_END %08x\n",crc);
}
}
