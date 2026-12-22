#pragma once
#include <stdint.h>
#include <string.h>
#include <math.h>

struct Point {
    uint8_t mac[6];
    int8_t dbm;
};
struct Room {
    char name[81];
    uint8_t count;
    Point points[16];
};
static_assert(sizeof(Room) == 194, "USB layout changed");

// Mean absolute error between all pairwise RSSI differences.
// Subtracting residuals cancels any common signal shift.
inline int predictPrimary(const Room *rooms, int n, const Point *scan, int size) {
    float scores[24];
    if(n<1 || n>24) return -1;
    int hall=-1, local=-1;
    float closest=999;
    bool extra=false;
    int index=-1;
    float best=999, second=999;
    for(int i=0;i<n;++i){
        const Room &room=rooms[i];
        scores[i]=999;
        if(!strcmp(room.name,"hall")){
            if(hall<0) hall=i;
            else extra=true;
        }
        if(room.count<5 || room.count>16) continue;
        // Secondary indoor fingerprints only override a close absolute match.
        int primary=-1;
        bool shower=!strcmp(room.name,"shower");
        if(shower || !strcmp(room.name,"toilet")){
            for(int j=0;j<i;++j) if(!strcmp(room.name,rooms[j].name)){primary=j;break;}
        }
        int residual[16], hits=0, sum=0, absolute=0;
        for(int j=0;j<room.count;++j){
            const auto &ref=room.points[j];
            for(int k=0;k<size;++k){
                if(memcmp(scan[k].mac,ref.mac,6)) continue;
                int d=int(scan[k].dbm)-ref.dbm;
                absolute+=d>15 || d< -15 ? 15 : abs(d);
                for(int l=0;l<hits;++l) sum+=abs(d-residual[l]);
                residual[hits++]=d;
                break;
            }
        }
        if(primary>=0){
            float error=float(absolute+12*(room.count-hits))/room.count;
            if(hits>=5 && error<=(shower?5.45f:5.8f) && error<closest){
                closest=error;
                local=primary;
            }
            continue;
        }
        if(hits<5) continue;
        float score=2.f*sum/(hits*(hits-1))+6.f*(room.count-hits)/room.count;
        // Additional hall references compete as a single zone.
        if(hall>=0 && i!=hall && !strcmp(room.name,"hall")){
            if(score<scores[hall]) scores[hall]=score;
            continue;
        }
        scores[i]=score;
        if(score<best){second=best;best=score;index=i;}
        else if(score<second) second=score;
    }
    if(local>=0) return local;
    if(extra){
        auto bath=[&](int i){
            return !strcmp(rooms[i].name,"toilet") || !strcmp(rooms[i].name,"shower");
        };
        // Keep confident decisions for kitchen and bedrooms from the primary model.
        if(index>=0 && index!=hall && !bath(index) && best<=15.f && second-best>=2.f)
            return index;
        best=second=999;
        index=-1;
        for(int i=0;i<n;++i){
            float score=scores[i]+(bath(i)?1.f:0.f);
            if(score<best){second=best;best=score;index=i;}
            else if(score<second) second=score;
        }
    }
    return best<=15.f && second-best>=2.f ? index : -1;
}

struct Tracker {
    int active=-1, prev=-1, older=-1;
    uint32_t last=0, seen=0;
    int update(int label,uint32_t now){
        if(now-last>10000) *this=Tracker{};
        last=now;
        if(active>=0 && now-seen>=20000) active=-1;
        if(label>=0 && (active==label || prev==label || older==label)){
            if(active!=label) prev=-1;
            active=label;
            seen=now;
        }
        older=prev;
        prev=label;
        return active;
    }
};

// The optional suffix consists of absolute RSSI references for the kitchen end.
inline int predict(const Room *rooms,int n,const Point *scan,int size){
    static const char *const layout[]={"554","kitchen","556","hall","toilet","shower",
        "hall","hall","shower","toilet","kitchen","hall","hall","shower","shower","shower"};
    if(n!=16) return predictPrimary(rooms,n,scan,size);
    for(int i=0;i<n;++i)
        if(strcmp(rooms[i].name,layout[i])) return predictPrimary(rooms,n,scan,size);
    int base=predictPrimary(rooms,10,scan,size);
    if(base>=0 && base!=1 && base!=3 && base!=5) return base;
    auto error=[&](int i){
        const Room &r=rooms[i];
        if(r.count<5 || r.count>16) return 999.f;
        int total=0;
        for(int j=0;j<r.count;++j){
            int cost=12;
            for(int k=0;k<size;++k){
                if(memcmp(scan[k].mac,r.points[j].mac,6)) continue;
                int delta=abs(int(scan[k].dbm)-r.points[j].dbm);
                cost=delta>15?15:delta;
                break;
            }
            total+=cost;
        }
        return float(total)/r.count;
    };
    float best=7.f;
    int zone=-1;
    for(int i=10;i<16;++i){
        int target=i==10?1:i<=12?3:5;
        float cost=error(i)-(target==3?0.65f:0.f);
        if(cost<best){best=cost;zone=target;}
    }
    if(zone<0 || (base==3 && zone==1)) return base;
    const int outside[]={0,2,4,7,9};
    for(int i:outside) if(error(i)<=best+0.5f) return base;
    return zone;
}
