#pragma once
// Called only by the Arduino loop, between completed scans.
constexpr int defaultTarget = 24;
int target = defaultTarget;
int maxTarget(){ return archive::remaining()/1024; }
int parseTarget(const String &value){
    if(value.isEmpty() || value.length()>4) return 0;
    int n=0;
    for(size_t i=0;i<value.length();++i){
        if(value[i]<'0' || value[i]>'9') return 0;
        n=n*10+(value[i]-'0');
    }
    return n;
}
struct Sample {
    uint8_t mac[6];
    int sum, hits;
};
Sample samples[192];
Room draft[capacity];
int draftN, used, passes;
String measuring, notice, accessToken;
bool skipScan;

String listRooms(const Room *a,int n) {
    String out="[";
    for(int i=0;i<n;++i) {
        bool duplicate=false;
        for(int j=0;j<i;++j) if(!strcmp(a[i].name,a[j].name)) duplicate=true;
        if(duplicate) continue;
        if(i) out+=",";
        out+=quoted(a[i].name);
    }
    return out+"]";
}
bool saveDraft(int n) {
    size_t bytes=n*sizeof(Room);
    if(n ? prefs.putBytes("draft",draft,bytes)!=bytes : !prefs.remove("draft")) {
        notice="Ошибка памяти. Черновик не изменён.";
        return false;
    }
    draftN=n;
    return true;
}
void collectRoom(int n) {
    if(!measuring.length()) return;
    if(skipScan){ skipScan=false; return; }
    if(!archive::append(measuring,found)){
        measuring="";
        notice="Запись остановлена. Выгрузите архив по USB. Предыдущие сканы сохранены.";
        return;
    }
    if(n<3){notice="Мало сетей. Жду следующего сканирования.";return;}
    notice="";
    for(int i=0;i<n;++i){
        auto &ap=records[i];
        if(!strcmp((char*)ap.ssid,hotspot)||!strcmp((char*)ap.ssid,ssid)) continue;
        int j=0;
        while(j<used && memcmp(samples[j].mac,ap.bssid,6)) ++j;
        if(j==used){
            if(used==192) continue;
            memcpy(samples[used++].mac,ap.bssid,6);
        }
        samples[j].sum+=ap.rssi;
        samples[j].hits++;
    }
    if(++passes<target) return;
    Room r{};
    strlcpy(r.name,measuring.c_str(),sizeof(r.name));
    measuring="";
    for(int i=0;i<16;++i){
        int best=-1,score=-1000;
        for(int j=0;j<used;++j){
            auto &s=samples[j];
            if(s.hits*3<target*2) continue;
            int rank=s.sum/s.hits+(s.hits*defaultTarget)/target;
            if(rank>score){best=j;score=rank;}
        }
        if(best<0) break;
        auto &s=samples[best];
        auto &p=r.points[r.count++];
        memcpy(p.mac,s.mac,6);
        p.dbm=roundf(float(s.sum)/s.hits);
        s.hits=0;
    }
    notice=String("Сканы записаны · ")+r.name+" · зачтено "+passes+" из "+target+" · всего "+archive::ordinal;
    if(r.count<5){notice+=". Мало точек для профиля.";return;}
    int slot=0;
    while(slot<draftN && strcmp(draft[slot].name,r.name)) ++slot;
    if(slot>=capacity){notice+=". Черновик заполнен.";return;}
    Room old=draft[slot];
    draft[slot]=r;
    if(!saveDraft(max(draftN,slot+1))){
        draft[slot]=old;
        notice="Сканы в архиве. Не удалось обновить черновик.";
    }
}
bool localClient(){
    return web.client().localIP()==WiFi.softAPIP() && web.hostHeader()==WiFi.softAPIP().toString();
}
String stateJson(){
    String body;
    body.reserve(5200);
    body=String("{\"active\":")+listRooms(rooms,roomCount)+",\"draft\":"+listRooms(draft,draftN)
        +",\"token\":"+quoted(accessToken.c_str())+",\"name\":"+quoted(measuring.c_str())
        +",\"message\":"+quoted(notice.c_str())+",\"current\":"+quoted(result>=0?rooms[result].name:"")
        +",\"done\":"+passes+",\"total\":"+target+",\"found\":"+found+",\"limit\":"+capacity+",\"stored\":"+archive::total+",\"free\":"+archive::remaining()+",\"maxTarget\":"+maxTarget()
        +",\"seq\":"+seq+",\"ageMs\":"+(millis()-completed)
        +",\"fresh\":"+(result>=0 && lastRaw==result?"true":"false")+"}";
    return body;
}
#ifndef ROOM_EVENTS
// One-way stream on the same origin. Never wait for a stalled phone.
WiFiClient viewers[2];
void pushState(WiFiClient &client, const String &frame){
    if(client.fd()<0) return;
    if(send(client.fd(),frame.c_str(),frame.length(),MSG_DONTWAIT)!=int(frame.length()))
        client.stop();
}
void livePage(){
    if(!localClient()) return web.send(403,"text/plain","Connect to ESP32-Rooms");
    for(auto &client:viewers){
        if(client.connected()) continue;
        client=web.client();
        client.setNoDelay(true);
        pushState(client,String("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nConnection: close\r\n\r\nretry: 800\ndata: ")+stateJson()+"\n\n");
        return;
    }
    web.send(503,"text/plain","Busy");
}
void publishScan(){
    if(viewers[0].fd()<0 && viewers[1].fd()<0) return;
    String frame=String("data: ")+stateJson()+"\n\n";
    for(auto &client:viewers) pushState(client,frame);
}
#endif
void statePage(){
    if(!localClient()) return web.send(403,"text/plain","Connect to ESP32-Rooms");
    String body=stateJson();
    web.sendHeader("Cache-Control","no-store");
    web.send(200,"application/json",body);
}
void editRoom(){
    if(!localClient() || web.arg("token")!=accessToken) return web.send(403,"text/plain","Обновите страницу");
    String op=web.arg("op"),name=web.arg("name");
    name.trim();
    if(op=="stop"){
        measuring="";
        notice="Замер остановлен. Уже записанные сканы остались в архиве.";
    } else if(measuring.length()) return web.send(409,"text/plain","Уже идёт замер");
    else if(op=="start"){
        if(!name.length()||name.length()>80)
            return web.send(400,"text/plain","Проверьте название и число комнат");
        for(size_t i=0;i<name.length();++i)
            if(uint8_t(name[i])<32||name[i]==127) return web.send(400,"text/plain","Недопустимый символ");
        int requested=web.hasArg("scans")?parseTarget(web.arg("scans")):defaultTarget;
        if(requested<1) return web.send(400,"text/plain","Введите целое число сканов от 1");
        if(requested>maxTarget() || archive::testNext)
            return web.send(409,"text/plain","Недостаточно места для этой серии. Уменьшите число сканов.");
        target=requested;
        archive::start();
        memset(samples,0,sizeof(samples));
        used=passes=0; skipScan=scanning; measuring=name; notice="";
    } else if(op=="remove"){
        int i=0;
        while(i<draftN && name!=draft[i].name) ++i;
        if(i==draftN) return web.send(404,"text/plain","Обновите страницу");
        Room old=draft[i]; draft[i]=draft[draftN-1];
        if(saveDraft(draftN-1)) notice="Удалено из черновика";
        else draft[i]=old;
    } else if(op=="apply" && draftN>=2 && web.arg("version")==listRooms(draft,draftN)){
        size_t bytes=draftN*sizeof(Room);
        if(prefs.putBytes("model1",draft,bytes)!=bytes)
            return web.send(507,"text/plain","Недостаточно памяти. Модель не изменена.");
        memcpy(rooms,draft,bytes);
        roomCount=draftN; tracker=Tracker{}; result=-1;
        notice=prefs.remove("draft")?"Модель обновлена. Проверьте комнату ниже.":"Модель обновлена, копия осталась в черновике.";
        if(!prefs.isKey("draft")) draftN=0;
    } else return web.send(409,"text/plain","Обновите страницу и проверьте список");
    statePage();
}
void calibrationSetup(){
    size_t n=prefs.isKey("draft")?prefs.getBytesLength("draft"):0;
    if(n && n<=sizeof(draft) && !(n%sizeof(Room)) && prefs.getBytes("draft",draft,n)==n)
        draftN=n/sizeof(Room);
    for(int i=0;i<4;i++) accessToken+=String(esp_random(),HEX);
    web.on("/state",HTTP_GET,statePage);
    web.on("/edit",HTTP_POST,editRoom);
}
