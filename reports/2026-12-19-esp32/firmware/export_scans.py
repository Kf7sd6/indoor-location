"""USB archive -> validated raw binary, JSON Lines and tidy CSV. No writes to flash."""
import argparse
import csv
import datetime
import json
import os
from pathlib import Path
import struct
import time
import zlib

HEADER = struct.Struct('<4s9Ii81s')
POINT = struct.Struct('<6sbBB')
PAGE = 256
MAX_BYTES = 0x160000


def read_usb(port):
    import serial
    with serial.Serial(None, 115200, timeout=1) as link:
        link.dtr = link.rts = False
        link.port = port
        link.open()
        deadline = time.monotonic() + 35
        retry = 0
        while time.monotonic() < deadline:
            if time.monotonic() >= retry:
                link.write(b'RAW_EXPORT\n')
                retry = time.monotonic() + 4
            line = link.readline()
            if line.startswith(b'RAW_BUSY'):
                raise RuntimeError('Дождитесь конца замера')
            if line.startswith(b'RAW_ERROR'):
                raise RuntimeError('Раздел архива недоступен')
            if not line.startswith(b'RAW_BEGIN '):
                continue
            size = int(line.split()[1])
            if not 0 <= size <= MAX_BYTES or size % PAGE:
                raise ValueError('Некорректный размер архива')
            link.timeout = 5
            data = bytearray()
            while len(data) < size:
                chunk = link.read(min(4096, size - len(data)))
                if not chunk:
                    raise IOError('Передача прервалась. Повторите выгрузку.')
                data.extend(chunk)
            end = link.readline().strip()
            if end != b'RAW_END %08x' % zlib.crc32(data):
                raise IOError('Ошибка контрольной суммы USB. Повторите выгрузку.')
            return bytes(data)
    raise TimeoutError('Нет ответа платы. Проверьте порт и версию прошивки.')


def parse(data):
    offset = 0
    while offset < len(data):
        if data[offset:offset+4] != b'RSC1' or offset + HEADER.size > len(data):
            print('Пропуск повреждённой страницы', offset)
            offset += PAGE
            continue
        _, length, crc, boot, series, ordinal, seq, start, end, utc, found, room = HEADER.unpack_from(data, offset)
        stop = offset + length
        if (length != HEADER.size + POINT.size * max(0, found) or stop > len(data)
                or zlib.crc32(data[offset+12:stop]) != crc):
            print('Повреждённый скан', offset)
            offset += PAGE
            continue
        points = [
            dict(bssid=mac.hex(':'), rssi=dbm, channel=channel, mobile=bool(flags & 1),
                 board_ap=bool(flags & 2))
            for mac, dbm, channel, flags in POINT.iter_unpack(data[offset+HEADER.size:stop])
        ]
        label = room.split(b'\0')[0].decode('utf-8')
        yield dict(room=label, diagnostic=not label, boot=boot, series=series, ordinal=ordinal,
                   seq=seq, start_ms=start, end_ms=end, utc=utc or None, found=found, points=points)
        offset = (stop + PAGE - 1) // PAGE * PAGE


def save(data, out):
    out.mkdir(parents=True, exist_ok=False, mode=0o700)
    (out / 'archive.bin').write_bytes(data)
    scans = list(parse(data))
    with (out / 'scans.jsonl').open('w', encoding='utf-8') as f:
        for scan in scans:
            print(json.dumps(scan, ensure_ascii=False), file=f)
    with (out / 'points.csv').open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.writer(f)
        writer.writerow('room boot series ordinal seq start_ms end_ms utc found bssid rssi channel mobile board_ap'.split())
        for scan in scans:
            if scan['diagnostic']:
                continue
            label = scan['room']
            if label.startswith(('=', '+', '-', '@')):
                label = "'" + label
            for point in scan['points']:
                writer.writerow([label, *[scan[k] for k in ('boot','series','ordinal','seq','start_ms','end_ms','utc','found')],
                                 *[point[k] for k in ('bssid','rssi','channel','mobile','board_ap')]])
    print('Проверено сканов:', len(scans), 'из них диагностических:',sum(s['diagnostic'] for s in scans))
    for name in sorted({s['room'] for s in scans if s['room']}):
        group = [s for s in scans if s['room']==name]
        print(name, 'серий',len({(s['boot'],s['series']) for s in group}), 'сканов',len(group))
    print(out.resolve())


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', default='/dev/ttyUSB0')
    parser.add_argument('--file', type=Path, help='Разобрать уже выгруженный archive.bin')
    parser.add_argument('--out', type=Path)
    args = parser.parse_args()
    raw = args.file.read_bytes() if args.file else read_usb(args.port)
    save(raw, args.out or Path(__file__).parent / 'measurements' / datetime.datetime.now().strftime('%Y%m%d-%H%M%S'))
