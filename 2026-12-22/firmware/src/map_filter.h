#pragma once
#include "matcher.h"
namespace roommap {
struct Stat {
    float center, invSD, visible, missing;
    bool anchor;
};
struct Profile {
    int zone;
    const Stat *stats;
};
#include "generated.h"

inline bool channel(uint8_t c){return (c>=1 && c<=7) || c==10 || c==11;}
struct Filter {
    float state[6]={};
    uint32_t last=0;
    int infer(const Point *scan,int size,uint32_t now){
        if(now-last>10000) memset(state,0,sizeof(state));
        last=now;
        int8_t samples[keyCount];
        for(int k=0;k<keyCount;k++){
            samples[k]=0;
            for(int j=0;j<size;j++) if(!memcmp(keys[k],scan[j].mac,6)){
                samples[k]=scan[j].dbm;
                break;
            }
        }
        float costs[6];
        for(float &v:costs)v=1e5f;
        for(const auto &profile:profiles){
            int hits=0;
            float cost=0;
            for(int k=0;k<keyCount;k++){
                const Stat &s=profile.stats[k];
                if(!samples[k]){cost+=s.missing;continue;}
                hits+=s.anchor;
                float z=(samples[k]-s.center)*s.invSD;
                cost+=s.visible+2*log1pf(z*z/3);
            }
            if(hits>=5 && cost<costs[profile.zone]) costs[profile.zone]=cost;
        }
        float total=0;
        for(float &v:state){v=expf(-v/3);total+=v;}
        float best=1e5f,second=1e5f;
        int index=-1;
        for(int i=0;i<6;i++){
            state[i]=costs[i]-3*logf(.75f*state[i]/total+.25f/6);
            if(state[i]<best){second=best;best=state[i];index=i;}
            else if(state[i]<second) second=state[i];
        }
        if(index<0){memset(state,0,sizeof(state));return -1;}
        for(float &v:state)v-=best;
        return second-best>2 ? index : -1;
    }
};
}
