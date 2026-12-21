const SVGNS = "http://www.w3.org/2000/svg";

// Зоны — контракт с прошивкой ESP32: эти же имена буква в букву
// записываются на плате (http://192.168.4.1/record) и приходят в
// POST /api/events как поле zone. Лестницы и лифты — не зоны.
const ZONES = {
  "Коридор А1": { name: "Коридор А1, 8 этаж", short: "Коридор", floor: 8 },
  "826": { name: "Комната 826", short: "Комната", floor: 8 },
  "Коридор А2": { name: "Коридор А2, 9 этаж", short: "Коридор", floor: 9 },
  "917": { name: "Комната 917", short: "Комната", floor: 9 },
};

const ORDER = ["Коридор А1", "826", "Коридор А2", "917"];
const FLOOR_IDS = [8, 9];

// Геометрия схематичная, по фото планов эвакуации 8 и 9 этажей
// общежития №2: стены, коридор, комнаты, лифты, лестница.
function rowRooms(x0, x1, n, y, h) {
  const rects = [];
  const w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) rects.push({ x: x0 + i * w, y, w, h });
  return rects;
}

const FLOORS = {
  8: {
    title: "8 этаж",
    caption: "Коридор А1 · 826",
    view: "0 0 1000 750",
    zones: {
      "Коридор А1": { x: 432, y: 436, w: 544, h: 46 },
      "826": { x: 432, y: 482, w: 64, h: 259 },
    },
    circ: [
      { x: 312, y: 189, w: 664, h: 552 },
      { x: 116, y: 7, w: 196, h: 552 },
    ],
    rooms: [
      { x: 116, y: 13, w: 164, h: 143 },
      { x: 116, y: 156, w: 164, h: 143 },
      { x: 116, y: 299, w: 164, h: 156 },
      { x: 116, y: 455, w: 164, h: 104 },
      { x: 320, y: 189, w: 60, h: 247 },
      { x: 380, y: 189, w: 52, h: 247 },
      { x: 432, y: 189, w: 64, h: 247 },
      { x: 496, y: 189, w: 84, h: 247 },
      { x: 580, y: 189, w: 44, h: 247 },
      { x: 624, y: 189, w: 64, h: 247 },
      { x: 688, y: 189, w: 60, h: 247 },
      { x: 748, y: 189, w: 68, h: 247 },
      { x: 816, y: 189, w: 64, h: 247 },
      { x: 880, y: 189, w: 96, h: 247 },
      { x: 320, y: 482, w: 112, h: 259 },
      { x: 496, y: 482, w: 72, h: 259 },
      { x: 568, y: 482, w: 56, h: 259 },
      { x: 624, y: 482, w: 56, h: 259 },
      { x: 680, y: 482, w: 56, h: 259 },
      { x: 736, y: 482, w: 56, h: 259 },
      { x: 792, y: 482, w: 56, h: 259 },
      { x: 848, y: 482, w: 56, h: 259 },
      { x: 904, y: 482, w: 72, h: 259 },
    ],
    lifts: { x: 536, y: 273, w: 44, h: 150, lx: 528, ly: 340, anchor: "end" },
    stair: { x: 8, y: 13, w: 84, h: 72 },
    cont: { chev: "978,446 992,459 978,472", lx: 968, ly: 500, label: "продолжение" },
  },
  9: {
    title: "9 этаж",
    caption: "Коридор А2 · 917",
    view: "0 0 920 560",
    zones: {
      "Коридор А2": { x: 512, y: 240, w: 376, h: 58 },
      "917": { x: 512, y: 299, w: 80, h: 240 },
    },
    circ: [{ x: 20, y: 20, w: 868, h: 520 }],
    rooms: [
      ...rowRooms(112, 592, 6, 26, 214),
      ...rowRooms(112, 512, 5, 299, 240),
      ...rowRooms(686, 888, 4, 26, 214),
      ...rowRooms(686, 888, 4, 299, 227),
    ],
    lifts: { x: 68, y: 104, w: 44, h: 136, lx: 60, ly: 176, anchor: "end" },
    stair: { x: 618, y: 39, w: 68, h: 169 },
  },
};

let people = [];
let selectedId = null;
let selectedZone = null;
let activeFloor = 8;
let shownFloor = 0;
let uiDirty = true;

const plansEl = document.getElementById("plans");

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function anchorNorm(id) {
  const h = hash(id);
  return {
    nx: 0.16 + ((h % 1000) / 1000) * 0.68,
    ny: 0.2 + (((h >>> 10) % 1000) / 1000) * 0.62,
  };
}

function makePerson(id, route, readyAt) {
  const a = anchorNorm(id);
  return {
    id,
    route,
    routeIndex: 0,
    zone: route[0],
    readyAt: route.length > 1 ? readyAt : Infinity,
    history: [{ zone: route[0], t: 0 }],
    waiting: false,
    nx: a.nx,
    ny: a.ny,
    tnx: a.nx,
    tny: a.ny,
  };
}

function counts() {
  const c = {};
  for (const id of ORDER) c[id] = 0;
  for (const p of people) c[p.zone] += 1;
  return c;
}

function zoneState(n) {
  return n > 0 ? "ok" : "empty";
}

function svgEl(name, attrs, parent) {
  const node = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

function syncFloor(floor) {
  if (floor === shownFloor) return;
  shownFloor = floor;
  for (const f of FLOOR_IDS) {
    document.getElementById(`floor-${f}`).closest(".floor-card").hidden = f !== floor;
    document.querySelector(`.floor-switch [data-floor="${f}"]`).setAttribute("aria-pressed", f === floor ? "true" : "false");
  }
}

function buildPlans() {
  plansEl.innerHTML = "";
  const sw = document.createElement("div");
  sw.className = "floor-switch";
  for (const floor of FLOOR_IDS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.floor = String(floor);
    btn.textContent = FLOORS[floor].title;
    btn.addEventListener("click", () => {
      selectedId = null;
      selectedZone = null;
      activeFloor = floor;
      syncFloor(floor);
    });
    sw.appendChild(btn);
  }
  plansEl.appendChild(sw);

  for (const floor of FLOOR_IDS) {
    const spec = FLOORS[floor];
    const card = document.createElement("article");
    card.className = "floor-card";
    card.innerHTML = `<div class="floor-head"><h2>${spec.title}</h2><p>${spec.caption}</p></div>`;
    const sheet = document.createElement("div");
    sheet.className = "sheet";
    const svg = svgEl("svg", { viewBox: spec.view, id: `floor-${floor}`, role: "img" }, sheet);
    svg.setAttribute("aria-label", `План, ${spec.title}, общежитие №2`);

    for (const r of spec.circ) svgEl("rect", { x: r.x, y: r.y, width: r.w, height: r.h, class: "circ" }, svg);
    for (const r of spec.rooms) svgEl("rect", { x: r.x, y: r.y, width: r.w, height: r.h, class: "room" }, svg);
    for (const [id, r] of Object.entries(spec.zones)) {
      svgEl("rect", {
        "data-zone": id,
        class: "zone empty",
        x: r.x,
        y: r.y,
        width: r.w,
        height: r.h,
        rx: "2",
      }, svg);
    }

    if (spec.lifts) {
      const l = spec.lifts;
      for (const dy of [0, l.h / 2]) {
        const y = l.y + dy;
        svgEl("rect", { x: l.x, y, width: l.w, height: l.h / 2, class: "lift" }, svg);
        svgEl("line", { x1: l.x, y1: y, x2: l.x + l.w, y2: y + l.h / 2, class: "liftx" }, svg);
        svgEl("line", { x1: l.x + l.w, y1: y, x2: l.x, y2: y + l.h / 2, class: "liftx" }, svg);
      }
      svgEl("text", { class: "zsub", x: l.lx, y: l.ly, "text-anchor": l.anchor }, svg).textContent = "Лифт";
    }

    if (spec.stair) {
      const st = spec.stair;
      svgEl("rect", { x: st.x, y: st.y, width: st.w, height: st.h, class: "stairblk" }, svg);
      for (let y = st.y + 14; y <= st.y + st.h - 14; y += 14) {
        svgEl("line", { x1: st.x + 6, y1: y, x2: st.x + st.w - 6, y2: y, class: "step" }, svg);
      }
      svgEl("text", { class: "zsub", x: st.x + st.w / 2, y: st.y + st.h - 6, "text-anchor": "middle" }, svg).textContent = "Лестница";
    }
    if (spec.cont) {
      svgEl("polyline", { points: spec.cont.chev, class: "chev" }, svg);
      svgEl("text", { class: "zsub", x: spec.cont.lx, y: spec.cont.ly, "text-anchor": "end" }, svg).textContent = spec.cont.label;
    }

    for (const [id, r] of Object.entries(spec.zones)) {
      const narrow = r.w < 160;
      svgEl("text", { class: "zid", x: r.x + 10, y: r.y + 22 }, svg).textContent = id;
      svgEl("text", {
        class: "zcount",
        x: narrow ? r.x + 10 : r.x + r.w - 10,
        y: narrow ? r.y + 40 : r.y + 22,
        "text-anchor": narrow ? "start" : "end",
        "data-count": id,
      }, svg).textContent = "0";
      if (narrow) svgEl("text", { class: "zname", x: r.x + 10, y: r.y + 58 }, svg).textContent = ZONES[id].short.toLowerCase();
    }

    const peopleLayer = svgEl("g", { id: `people-${floor}` }, svg);
    peopleLayer.dataset.floor = String(floor);
    sheet.appendChild(svg);
    card.appendChild(sheet);
    plansEl.appendChild(card);
    svg.addEventListener("click", onPlanClick);
  }
  syncFloor(activeFloor);
}

function onPlanClick(event) {
  const person = event.target.closest("[data-person]");
  if (person) {
    selectPerson(person.dataset.person);
    return;
  }
  const zone = event.target.closest("[data-zone]");
  if (zone) selectZone(zone.dataset.zone);
}

function floorsOf(zone) {
  return [ZONES[zone].floor];
}

function buildDots() {
  for (const floor of FLOOR_IDS) document.getElementById(`people-${floor}`).innerHTML = "";
  for (const p of people) {
    for (const floor of floorsOf(p.zone)) {
      const layer = document.getElementById(`people-${floor}`);
      const g = svgEl("g", { "data-person": p.id, "data-floor": String(floor) }, layer);
      svgEl("circle", { class: "tag", r: "7", cx: "0", cy: "0" }, g);
      const title = svgEl("title", {}, g);
      title.textContent = p.id;
    }
  }
}

function renderDots() {
  const c = counts();
  const focus = selectedId ? people.find((p) => p.id === selectedId)?.zone : selectedZone;
  syncFloor(focus ? ZONES[focus].floor : activeFloor);
  for (const floor of FLOOR_IDS) {
    const svg = document.getElementById(`floor-${floor}`);
    for (const id of Object.keys(FLOORS[floor].zones)) {
      const rect = svg.querySelector(`rect[data-zone="${id}"]`);
      const state = zoneState(c[id]);
      rect.setAttribute("class", `zone ${state}${focus === id ? " focus" : ""}`);
      svg.querySelector(`[data-count="${id}"]`).textContent = String(c[id]);
    }
  }
  for (const p of people) {
    const floor = ZONES[p.zone].floor;
    const layer = document.getElementById(`people-${floor}`);
    const g = layer.querySelector(`[data-person="${p.id}"]`);
    if (!g) continue;
    const rect = FLOORS[floor].zones[p.zone];
    const padTop = rect.h < 80 ? 25 : 72;
    const padBot = rect.h < 80 ? 6 : 10;
    const x = rect.x + 14 + p.nx * (rect.w - 28);
    const y = rect.y + padTop + p.ny * (rect.h - padTop - padBot);
    const circle = g.querySelector("circle");
    circle.setAttribute("cx", x.toFixed(1));
    circle.setAttribute("cy", y.toFixed(1));
    const selected = p.id === selectedId;
    circle.setAttribute("r", selected ? "9" : "6.5");
    circle.setAttribute("fill", selected ? "#0f6e73" : "#1c1915");
    circle.setAttribute("class", `tag${selected ? " sel" : ""}${p.waiting ? " wait" : ""}`);
  }
}

function selectPerson(id) {
  selectedId = id;
  selectedZone = null;
  uiDirty = true;
}

function selectZone(id) {
  selectedZone = id;
  selectedId = null;
  uiDirty = true;
}

buildPlans();

// —— Имитация меток (страница /demo) ——

const EDGES = [
  { a: "826", b: "Коридор А1", cap: 2 },
  { a: "Коридор А1", b: "Коридор А2", cap: 2 },
  { a: "Коридор А2", b: "917", cap: 2 },
];

const ADJ = {};
for (const id of ORDER) ADJ[id] = [];
for (const e of EDGES) {
  ADJ[e.a].push(e.b);
  ADJ[e.b].push(e.a);
}

const SCENARIOS = {
  home: {
    title: "По местам",
    build() {
      return seats([
        ["826", 3],
        ["Коридор А1", 2],
        ["Коридор А2", 2],
        ["917", 3],
      ]);
    },
  },
  walk: {
    title: "Прогулка",
    build() {
      const people = [];
      let n = 1;
      const go = (from, rest, ready) => {
        people.push(makePerson(nextId(n++), [from, ...rest], ready));
      };
      for (let i = 0; i < 2; i++) go("826", ["Коридор А1"], 5 + (i % 3));
      for (let i = 0; i < 3; i++) go("826", ["Коридор А1", "Коридор А2"], 6 + (i % 4));
      for (let i = 0; i < 2; i++) go("826", ["Коридор А1", "Коридор А2", "917"], 8 + (i % 3));
      for (let i = 0; i < 2; i++) go("917", ["Коридор А2"], 5 + (i % 3));
      for (let i = 0; i < 3; i++) go("917", ["Коридор А2", "Коридор А1"], 7 + (i % 4));
      for (let i = 0; i < 2; i++) go("917", ["Коридор А2", "Коридор А1", "826"], 9 + (i % 3));
      return people;
    },
  },
};

const T_MAX = 80;
const SPEEDS = [1, 4, 10];

let scenarioId = "walk";
let t = 0;
let running = false;
let speed = 4;
let query = "";
let acc = 0;
let lastFrame = 0;

const sim = {
  turn: {},
  flows: {},
  peak: {},
  waitingIn: {},
};

const rosterEl = document.getElementById("roster");
const detailEl = document.getElementById("detail");
const statsEl = document.getElementById("stats");
const asideEl = document.getElementById("aside");

function nextId(n) {
  return `A-${String(n).padStart(3, "0")}`;
}

function seats(pairs) {
  const list = [];
  let n = 1;
  for (const [zone, count] of pairs) {
    for (let i = 0; i < count; i++) list.push(makePerson(nextId(n++), [zone], Infinity));
  }
  return list;
}

function dwell(zone) {
  return zone.startsWith("Коридор") ? 4 : 3;
}

function clock(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function loadScenario(id, autoplay) {
  scenarioId = id;
  people = SCENARIOS[id].build();
  t = 0;
  acc = 0;
  sim.turn = {};
  sim.flows = {};
  sim.peak = {};
  sim.waitingIn = {};
  for (const z of ORDER) sim.peak[z] = 0;
  notePeaks();
  selectedId = null;
  selectedZone = null;
  running = Boolean(autoplay);
  uiDirty = true;
  buildDots();
}

function notePeaks() {
  const c = counts();
  for (const z of ORDER) sim.peak[z] = Math.max(sim.peak[z] || 0, c[z]);
}

function step() {
  if (t >= T_MAX) {
    running = false;
    return;
  }
  t += 1;
  for (const p of people) p.waiting = false;

  const requests = [];
  for (const p of people) {
    if (p.routeIndex >= p.route.length - 1) continue;
    if (t < p.readyAt) continue;
    requests.push(p);
  }

  const admitted = new Set();
  const flows = {};

  const take = (list, cap, from, to) => {
    const n = Math.min(cap, list.length);
    for (let i = 0; i < n; i++) {
      const p = list[i];
      admitted.add(p);
      p.zone = to;
      p.routeIndex += 1;
      const done = p.routeIndex >= p.route.length - 1;
      p.readyAt = done ? Infinity : t + dwell(to);
      p.history.push({ zone: to, t });
      const a = anchorNorm(p.id);
      p.tnx = a.nx;
      p.tny = a.ny;
      const key = `${from}→${to}`;
      flows[key] = (flows[key] || 0) + 1;
    }
  };

  for (const edge of EDGES) {
    const forward = requests
      .filter((p) => !admitted.has(p) && p.zone === edge.a && p.route[p.routeIndex + 1] === edge.b)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const back = requests
      .filter((p) => !admitted.has(p) && p.zone === edge.b && p.route[p.routeIndex + 1] === edge.a)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    let fCap = 0;
    let bCap = 0;
    const key = `${edge.a}|${edge.b}`;
    if (forward.length && back.length) {
      if ((sim.turn[key] || 0) % 2 === 0) fCap = edge.cap;
      else bCap = edge.cap;
      sim.turn[key] = (sim.turn[key] || 0) + 1;
    } else if (forward.length) fCap = edge.cap;
    else bCap = edge.cap;
    take(forward, fCap, edge.a, edge.b);
    take(back, bCap, edge.b, edge.a);
  }

  const waitingIn = {};
  for (const z of ORDER) waitingIn[z] = 0;
  for (const p of requests) {
    if (!admitted.has(p)) {
      p.waiting = true;
      waitingIn[p.zone] += 1;
    }
  }
  sim.waitingIn = waitingIn;
  sim.flows = flows;
  notePeaks();
  if (t >= T_MAX) running = false;
  uiDirty = true;
  buildDots();
}

function renderRoster(c) {
  const q = query.trim().toLowerCase();
  let html = "";
  for (const id of ORDER) {
    const list = people.filter((p) => {
      if (p.zone !== id) return false;
      if (!q) return true;
      return p.id.toLowerCase().includes(q) || ZONES[id].name.toLowerCase().includes(q);
    });
    if (!list.length) continue;
    html += `<button type="button" class="group-h" data-zone="${id}"><span>${esc(ZONES[id].name)}</span><span>${c[id]}</span></button>`;
    for (const p of list) {
      const mark = p.waiting ? "<small>ждёт</small>" : "<span>на месте</span>";
      html += `<button type="button" class="person${p.id === selectedId ? " on" : ""}${p.waiting ? " wait" : ""}" data-id="${esc(p.id)}"><b>${esc(p.id)}</b>${mark}</button>`;
    }
  }
  if (!html) html = `<p class="meta">Никого не найдено.</p>`;
  rosterEl.innerHTML = html;
}

function rssiRows(person) {
  const rows = ORDER.map((id) => {
    const noise = ((hash(person.id + id) + t * 13) % 7) - 3;
    let value = -99 + (noise % 3);
    if (id === person.zone) value = -62 + noise;
    else if (ADJ[person.zone].includes(id)) value = -84 + noise;
    return { id, value };
  });
  rows.sort((a, b) => b.value - a.value);
  return rows.slice(0, 4).map((r) => {
    const here = r.id === person.zone;
    return `<tr class="${here ? "here" : ""}"><td>${esc(r.id)} · ${esc(ZONES[r.id].short)}</td><td class="num">${r.value} дБм</td></tr>`;
  }).join("");
}

function renderDetail(c) {
  if (selectedId) {
    const p = people.find((x) => x.id === selectedId);
    if (!p) {
      detailEl.innerHTML = "";
      return;
    }
    const zone = ZONES[p.zone];
    const path = p.history.map((h) => `<li><time>${clock(h.t)}</time>${esc(ZONES[h.zone].name)}</li>`).join("");
    const next = p.route[p.routeIndex + 1];
    const motion = next
      ? (p.waiting ? `Ждёт проход в ${ZONES[next].name}. Пока ждёт, числится здесь.` : `Дальше по маршруту: ${ZONES[next].name}.`)
      : "Маршрут завершён, человек остаётся в этой зоне.";
    detailEl.innerHTML = `
      <p class="card-title">Человек</p>
      <p class="who">${esc(p.id)}</p>
      <p class="where">${esc(zone.name)}</p>
      <p class="meta">${esc(motion)}</p>
      <p class="card-title">Какой приёмник слышит метку</p>
      <table class="rssi"><thead><tr><th>Помещение</th><th></th></tr></thead><tbody>${rssiRows(p)}</tbody></table>
      <p class="meta">Сильный сигнал назначает помещение. Соседние приёмники слышат метку слабее. Координату с точностью 2 м прототип не выдаёт.</p>
      <p class="card-title">Где был</p>
      <ul class="timeline">${path}</ul>`;
    return;
  }

  if (selectedZone) {
    const n = c[selectedZone];
    const inside = people.filter((p) => p.zone === selectedZone);
    const buttons = inside.map((p) => `<button type="button" class="person" data-id="${esc(p.id)}"><b>${esc(p.id)}</b><span>${p.waiting ? "ждёт" : "на месте"}</span></button>`).join("");
    detailEl.innerHTML = `
      <p class="card-title">Помещение</p>
      <p class="who">${esc(selectedZone)}</p>
      <p class="where">${esc(ZONES[selectedZone].name)}</p>
      <div class="kv">
        <span>Сейчас</span><b>${n} чел.</b>
        <span>Ждут проход</span><b>${sim.waitingIn[selectedZone] || 0}</b>
        <span>Максимум за прогон</span><b>${sim.peak[selectedZone] || 0}</b>
      </div>
      <p class="meta">Лестницы и лифты — элементы плана, а не зоны присутствия.</p>
      <div class="roster-inline">${buttons || `<p class="meta">В зоне никого.</p>`}</div>`;
    return;
  }

  detailEl.innerHTML = `
    <p class="card-title">Слежение</p>
    <p class="where">Выберите метку</p>
    <p class="meta">Нужен конкретный человек, а не только сумма по комнате. Нажмите точку на плане или строку в списке — откроется его помещение и какой приёмник его слышит.</p>`;
}

function renderStats(c) {
  const sum = ORDER.reduce((s, id) => s + c[id], 0);
  const ok = sum === people.length;
  statsEl.innerHTML = `
    <div class="chip"><span>Время модели</span><strong>${clock(t)}</strong></div>
    <div class="chip"><span>Шаг</span><strong>1 с · ${speed}×</strong></div>
    <div class="chip"><span>Люди</span><strong>${sum}${ok ? "" : " !"}</strong></div>
    <div class="chip"><span>Сценарий</span><strong>${esc(SCENARIOS[scenarioId].title)}</strong></div>`;

  document.getElementById("btnPlay").textContent = t >= T_MAX ? "Ещё раз" : running ? "Пауза" : "Пуск";
  document.querySelectorAll("#scenarios button").forEach((btn) => {
    btn.setAttribute("aria-pressed", btn.dataset.scenario === scenarioId ? "true" : "false");
  });
  document.querySelectorAll("#speeds button").forEach((btn) => {
    btn.setAttribute("aria-pressed", Number(btn.dataset.speed) === speed ? "true" : "false");
  });
}

function renderPanels() {
  const c = counts();
  renderRoster(c);
  renderDetail(c);
  renderStats(c);
  renderDots();
}

function wire() {
  const scenarios = document.getElementById("scenarios");
  for (const [id, spec] of Object.entries(SCENARIOS)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.scenario = id;
    btn.textContent = spec.title;
    btn.addEventListener("click", () => loadScenario(id, id !== "home"));
    scenarios.appendChild(btn);
  }
  const speeds = document.getElementById("speeds");
  for (const value of SPEEDS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.speed = String(value);
    btn.textContent = `${value}×`;
    btn.addEventListener("click", () => {
      speed = value;
      uiDirty = true;
    });
    speeds.appendChild(btn);
  }

  document.getElementById("btnPlay").addEventListener("click", () => {
    if (t >= T_MAX) {
      loadScenario(scenarioId, true);
      return;
    }
    running = !running;
    uiDirty = true;
  });
  document.getElementById("btnStep").addEventListener("click", () => {
    running = false;
    step();
  });
  document.getElementById("btnReset").addEventListener("click", () => loadScenario(scenarioId, false));
  document.getElementById("search").addEventListener("input", (event) => {
    query = event.target.value;
    uiDirty = true;
  });
  asideEl.addEventListener("click", (event) => {
    const person = event.target.closest("[data-id]");
    if (person) {
      selectPerson(person.dataset.id);
      return;
    }
    const zone = event.target.closest("[data-zone]");
    if (zone) selectZone(zone.dataset.zone);
  });
  window.addEventListener("keydown", (event) => {
    if (event.target.matches("input, textarea")) return;
    if (event.code === "Space") {
      event.preventDefault();
      document.getElementById("btnPlay").click();
    }
  });

  const legend = document.getElementById("legend");
  legend.innerHTML = `
    <h3>Цвет зоны</h3>
    <div class="swatch"><i class="empty"></i><span>Меток нет</span></div>
    <div class="swatch"><i class="ok"></i><span>Есть метки</span></div>`;
}

function frame(now) {
  if (!lastFrame) lastFrame = now;
  const dt = Math.min(100, now - lastFrame);
  lastFrame = now;
  if (running) {
    acc += dt * speed;
    let guard = 0;
    while (acc >= 1000 && running && guard < 40) {
      acc -= 1000;
      step();
      guard += 1;
    }
  }
  for (const p of people) {
    p.nx += (p.tnx - p.nx) * 0.2;
    p.ny += (p.tny - p.ny) * 0.2;
  }
  if (uiDirty) {
    renderPanels();
    uiDirty = false;
  } else {
    renderDots();
  }
  requestAnimationFrame(frame);
}

wire();
loadScenario("walk", true);
renderPanels();
uiDirty = false;
requestAnimationFrame(frame);
