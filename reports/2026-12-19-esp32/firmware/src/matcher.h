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

inline int predict(const Room *rooms, int n, const Point *scan, int size) {
    int index = -1;
    float best = 1e6f, second = 1e6f;
    for (int i = 0; i < n; ++i) {
        const Room &room = rooms[i];
        int sum = 0, matches = 0;
        for (int j = 0; j < room.count; ++j) {
            const Point &ref = room.points[j];
            int delta = 22;
            for (int k = 0; k < size; ++k) {
                if (memcmp(scan[k].mac, ref.mac, 6) == 0) {
                    delta = scan[k].dbm - ref.dbm;
                    ++matches;
                    break;
                }
            }
            sum += delta * delta;
        }
        if (matches < 3 || matches * 2 < room.count) continue;
        float score = sqrtf(float(sum) / room.count);
        if (score < best) {
            second = best;
            best = score;
            index = i;
        } else if (score < second) second = score;
    }
    return best <= 16 && second - best >= 2 ? index : -1;
}
