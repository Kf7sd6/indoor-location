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
    int section;
};
#include "generated.h"

inline bool channel(uint8_t c){return (c>=1 && c<=7) || c==10 || c==11;}
struct Filter {
    // Sections are local only. All three are reported as hall.
    enum {NONE, END_554, MIDDLE, END_KITCHEN};
    int section=NONE, previousSection=NONE, previousWinner=-1;
    float state[6]={};
    uint32_t last=0;
    int infer(const Point *scan,int size,uint32_t now){
        if(now-last>10000) *this=Filter{};
        last=now;
        int8_t samples[keyCount];
        for(int k=0;k<keyCount;k++){
            samples[k]=0;
            for(int j=0;j<size;j++) if(!memcmp(keys[k],scan[j].mac,6)){
                samples[k]=scan[j].dbm;
                break;
            }
        }
        float sectionCosts[4]={1e5f,1e5f,1e5f,1e5f};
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
            if(hits<5)continue;
            if(profile.zone>=0 && cost<costs[profile.zone]) costs[profile.zone]=cost;
            if(profile.section && cost<sectionCosts[profile.section])
                sectionCosts[profile.section]=cost;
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
        if(index<0){memset(state,0,sizeof(state));previousSection=NONE;previousWinner=-1;return -1;}
        for(float &v:state)v-=best;
        int winner=-1;
        for(int i=0;i<6;i++)if(costs[i]<1e5f && (winner<0 || costs[i]<costs[winner]))winner=i;
        bool repeated=winner>=0 && winner==previousWinner;
        previousWinner=winner;
        int part=NONE;
        if(index==HALL && winner==HALL && second-best>2){
            for(int i=1;i<=3;i++)if(sectionCosts[i]<sectionCosts[part])part=i;
            float runner=1e5f;
            for(int i=1;i<=3;i++)if(i!=part && sectionCosts[i]<runner)runner=sectionCosts[i];
            float lead=runner-sectionCosts[part];
            if(runner>=1e5f || lead<4)part=NONE;
            // Strong readings work on short walks. Otherwise require a repeat.
            if(part && (lead>=14 || part==previousSection)){
                if(section && abs(section-part)==2){
                    if(part==previousSection)section=MIDDLE;
                }else section=part;
            }
        }
        previousSection=part;
        if(second-best<=2)return -1;
        if((index==TOILET || index==WASHROOM) && (!repeated || winner!=index))return -1;
        if(index!=HALL)section=NONE;
        return index;
    }
};
}
