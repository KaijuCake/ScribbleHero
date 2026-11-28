"use strict";
const W = 960,
  H = 540,
  DT = 1 / 60,
  $ = (id) => document.getElementById(id),
  c = $("game"),
  ctx = c.getContext("2d");
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const wavePlan = {
  total: 25,
  waves: [
    [5, 400, 450],
    [8, 250, 350],
    [12, 200, 250],
  ].map(([count, delay, interval]) =>
    Array.from({ length: count }, (_, index) => ({
      at: 1000 + delay + index * interval,
    })),
  ),
};
class WaveClock {
  constructor(plan) {
    this.plan = plan;
    this.wave = 0;
    this.cursor = 0;
    this.ms = 0;
    this.intermission = 0;
    this.spawned = 0;
    this.done = false;
  }
  step(dt, alive, spawn) {
    if (this.done) return;
    let events = this.plan.waves[this.wave];
    if (this.cursor === events.length) {
      if (alive) {
        this.intermission = 0;
        return;
      }
      if (this.wave === this.plan.waves.length - 1) {
        this.done = true;
        return;
      }
      this.intermission += dt * 1000;
      if (this.intermission >= 2000) {
        this.wave++;
        this.cursor = 0;
        this.ms = 0;
        this.intermission = 0;
      }
      return;
    }
    this.ms += dt * 1000;
    while (
      this.cursor < events.length &&
      events[this.cursor].at <= this.ms + 1e-6 &&
      alive < 220
    ) {
      spawn(events[this.cursor++]);
      this.spawned++;
      alive++;
    }
  }
}
const ARCHETYPES = [
  { name: "Walker", hp: 2, speed: 76, radius: 15, contact: 8 },
  { name: "Robot", hp: 5, speed: 42, radius: 19, contact: 14 },
  { name: "Shooter", hp: 2, speed: 60, radius: 15, contact: 6 },
];
const GUN = {
  name: "Blaster",
  interval: 0.13,
  speed: 580,
  damage: 1,
  ttl: 1.2,
  muzzle: 25,
  spread: [0],
  audio: "shot",
  color: "#ffdf90",
  radius: 3,
};
const WEAPONS = [
  GUN,
  {
    name: "Scatter",
    interval: 0.48,
    speed: 520,
    damage: 1,
    ttl: 0.68,
    muzzle: 25,
    spread: [-0.22, -0.11, 0, 0.11, 0.22],
    audio: "scatter",
    color: "#a7e5c5",
    radius: 3,
  },
  {
    name: "Bomb",
    interval: 0.7,
    speed: 440,
    damage: 4,
    ttl: 1.5,
    muzzle: 25,
    spread: [0],
    audio: "heavy",
    color: "#f0a77e",
    radius: 6,
    blast: 66,
  },
  {
    name: "Beam",
    interval: 0.85,
    damage: 3,
    range: 720,
    muzzle: 25,
    audio: "beam",
    color: "#9fe6ff",
    radius: 5,
  },
];
const AMMO_CAP = [Infinity, 30, 15, 18],
  AMMO_START = [Infinity, 12, 5, 6],
  AMMO_PICKUP = [0, 6, 3, 4];
// Earliest normalized intersection of a swept projectile segment with a circle.
function segmentHit(x, y, nx, ny, cx, cy, r) {
  let dx = nx - x,
    dy = ny - y,
    ox = x - cx,
    oy = y - cy,
    a = dx * dx + dy * dy,
    c = ox * ox + oy * oy - r * r;
  if (c <= 0) return 0;
  if (a === 0) return Infinity;
  let b = ox * dx + oy * dy,
    disc = b * b - a * c;
  if (disc < 0) return Infinity;
  let t = (-b - Math.sqrt(disc)) / a;
  return t >= 0 && t <= 1 ? t : Infinity;
}
function rayLimit(x, y, ux, uy) {
  return Math.max(
    0,
    Math.min(
      ux > 0 ? (W - x) / ux : ux < 0 ? -x / ux : Infinity,
      uy > 0 ? (H - y) / uy : uy < 0 ? (34 - y) / uy : Infinity,
    ),
  );
}
function muzzle(h, aim, gun = GUN) {
  const dx = aim.x - h.x,
    dy = aim.y - h.y,
    n = Math.hypot(dx, dy);
  if (!n) return null;
  const ux = dx / n,
    uy = dy / n,
    d = Math.min(gun.muzzle, n, rayLimit(h.x, h.y, ux, uy));
  return { x: h.x + ux * d, y: h.y + uy * d, ux, uy };
}

class Arena {
  constructor(plan = null, loadout = null) {
    this.loadout = loadout;
    this.campaign = plan ? new WaveClock(plan) : null;
    this.hero = { x: 480, y: 270, hp: 100 };
    this.enemies = [];
    this.bullets = [];
    this.hostile = [];
    this.score = 0;
    this.elapsed = 0;
    this.spawnTimer = 0.4;
    this.fireTimer = 0;
    this.hitTimer = 0;
    this.shots = 0;
    this.spawnCount = 0;
    this.weapon = 0;
    this.ammo = [...AMMO_START];
    this.pickups = [];
    this.effects = [];
    this.explosions = 0;
  }
  spawn() {
    const edge = Math.floor(Math.random() * 4);
    const offset = Math.random();
    const [x, y] = [
      [18, 36 + offset * 486],
      [942, 36 + offset * 486],
      [18 + offset * 924, 36],
      [18 + offset * 924, 522],
    ][edge];
    const style = this.campaign
      ? this.spawnCount % ARCHETYPES.length
      : Math.floor(Math.random() * ARCHETYPES.length);
    this.spawnCount++;
    this.enemies.push({
      x,
      y,
      hp: ARCHETYPES[style].hp,
      style,
      cooldown: 0.65 + offset * 0.8,
    });
  }
  selectWeapon(i) {
    if (
      !Number.isInteger(i) ||
      i < 0 ||
      i >= WEAPONS.length ||
      this.ammo[i] <= 0 ||
      i === this.weapon
    )
      return false;
    this.weapon = i;
    return true;
  }
  cycleWeapon(dir = 1) {
    for (let k = 1; k < WEAPONS.length; k++) {
      let i = (this.weapon + dir * k + WEAPONS.length) % WEAPONS.length;
      if (this.selectWeapon(i)) return true;
    }
    return false;
  }
  collectAmmo() {
    this.pickups = this.pickups.filter((p) => {
      if (
        Math.hypot(p.x - this.hero.x, p.y - this.hero.y) < 24 &&
        this.ammo[p.weapon] < AMMO_CAP[p.weapon]
      ) {
        this.ammo[p.weapon] = Math.min(
          AMMO_CAP[p.weapon],
          this.ammo[p.weapon] + AMMO_PICKUP[p.weapon],
        );
        return false;
      }
      p.ttl -= DT;
      return p.ttl > 0;
    });
  }
  damageEnemy(e, damage) {
    if (e.hp <= 0) return;
    e.hp = Math.max(0, e.hp - damage);
    if (e.hp === 0) {
      this.score++;
      if (this.score % 5 === 0 && this.pickups.length < 20)
        this.pickups.push({
          x: e.x,
          y: e.y,
          weapon: 1 + ((Math.floor(this.score / 5) - 1) % 3),
          ttl: 15,
        });
    }
  }
  effect(e) {
    if (this.effects.length >= 48) this.effects.shift();
    this.effects.push(e);
  }
  explode(x, y, b) {
    this.explosions++;
    const radius = WEAPONS[2].blast;
    for (const e of this.enemies) {
      if (
        e.hp > 0 &&
        Math.hypot(e.x - x, e.y - y) <= radius + ARCHETYPES[e.style].radius
      )
        this.damageEnemy(e, b.damage);
    }
    this.effect({ kind: "blast", x, y, radius, ttl: 0.24, maxTTL: 0.24 });
  }
  fireBeam(h, m, gun) {
    const x = m.x,
      y = m.y,
      ux = m.ux,
      uy = m.uy;
    const length = Math.min(gun.range, rayLimit(x, y, ux, uy));
    const nx = x + ux * length,
      ny = y + uy * length;
    for (const e of this.enemies)
      if (
        e.hp > 0 &&
        segmentHit(
          h.x,
          h.y,
          nx,
          ny,
          e.x,
          e.y,
          ARCHETYPES[e.style].radius + gun.radius,
        ) !== Infinity
      )
        this.damageEnemy(e, gun.damage);
    this.effect({
      kind: "beam",
      x: h.x,
      y: h.y,
      nx,
      ny,
      ttl: 0.13,
      maxTTL: 0.13,
    });
  }
  hurt(damage) {
    if (this.hitTimer > 0 || this.hero.hp <= 0) return;
    this.hero.hp = Math.max(0, this.hero.hp - damage);
    this.hitTimer = 0.45;
  }
  step(dx, dy, aim, fire) {
    let h = this.hero;
    if (h.hp <= 0 || this.campaign?.done) return;
    this.elapsed += DT;
    this.fireTimer -= DT;
    this.hitTimer -= DT;
    this.effects = this.effects.filter((e) => (e.ttl -= DT) > 0);
    if (this.campaign) {
      this.campaign.step(DT, this.enemies.length, () => this.spawn());
      if (this.campaign.done) {
        this.hostile = [];
        this.bullets = [];
        this.effects = [];
        return;
      }
    } else {
      this.spawnTimer -= DT;
      if (this.spawnTimer <= 0 && this.enemies.length < 220) {
        this.spawn();
        this.spawnTimer = Math.max(0.15, 0.85 - this.elapsed * 0.008);
      }
    }
    let n = Math.hypot(dx, dy);
    if (n) {
      h.x = clamp(
        h.x +
          (dx / n) *
            245 *
            DT *
            (this.loadout?.id === "boots" ? 1 + 0.08 * this.loadout.tier : 1),
        15,
        945,
      );
      h.y = clamp(
        h.y +
          (dy / n) *
            245 *
            DT *
            (this.loadout?.id === "boots" ? 1 + 0.08 * this.loadout.tier : 1),
        36,
        525,
      );
    }
    this.collectAmmo();
    if (this.ammo[this.weapon] <= 0) this.selectWeapon(0);
    const base = WEAPONS[this.weapon],
      gun =
        this.weapon === 0 && this.loadout?.id === "power"
          ? { ...base, damage: base.damage + 0.5 * this.loadout.tier }
          : base,
      m = muzzle(h, aim, gun);
    if (fire && this.fireTimer <= 0 && m) {
      if (this.weapon === 3) {
        this.fireBeam(h, m, gun);
      } else {
        const angle = Math.atan2(m.uy, m.ux);
        for (const offset of gun.spread) {
          let ux = Math.cos(angle + offset),
            uy = Math.sin(angle + offset),
            d = Math.hypot(m.x - h.x, m.y - h.y);
          const bullet = {
            x: h.x + ux * d,
            y: h.y + uy * d,
            originX: h.x,
            originY: h.y,
            vx: ux * gun.speed,
            vy: uy * gun.speed,
            ttl: gun.ttl,
            damage: gun.damage,
            weapon: this.weapon,
          };
          if (this.weapon === 2) {
            bullet.remaining = Math.max(
              0,
              Math.min(
                gun.speed * gun.ttl,
                Math.hypot(aim.x - h.x, aim.y - h.y),
                rayLimit(h.x, h.y, ux, uy),
              ) - d,
            );
          }
          this.bullets.push(bullet);
        }
      }
      if (this.weapon !== 0) this.ammo[this.weapon]--;
      this.fireTimer =
        gun.interval *
        (this.weapon === 0 && this.loadout?.id === "rapid"
          ? 1 - 0.08 * this.loadout.tier
          : 1);
      this.shots++;
      this.lastShotAudio = gun.audio;
    }
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const type = ARCHETYPES[e.style],
        x = h.x - e.x,
        y = h.y - e.y,
        d = Math.hypot(x, y),
        dir = d ? 1 / d : 0;
      const approach =
        e.style === 2 ? (d > 205 ? 1 : d < 145 ? -1 : 0) : d > 24 ? 1 : 0;
      e.x = clamp(e.x + x * dir * type.speed * DT * approach, 18, 942);
      e.y = clamp(e.y + y * dir * type.speed * DT * approach, 36, 522);
      if (d < 24) this.hurt(type.contact);
      if (e.style === 2) {
        e.cooldown -= DT;
        if (
          d <= 230 &&
          d > 24 &&
          e.cooldown <= 0 &&
          this.hostile.length < 220
        ) {
          this.hostile.push({
            x: e.x,
            y: e.y,
            vx: x * dir * 230,
            vy: y * dir * 230,
            ttl: 2.6,
          });
          e.cooldown = 1.35;
        }
      }
    }
    this.bullets = this.bullets.filter((b) => {
      const bomb = b.weapon === 2;
      let step = DT;
      if (bomb && Number.isFinite(b.remaining))
        step = Math.min(step, b.remaining / Math.hypot(b.vx, b.vy));
      let nx = b.x + b.vx * step,
        ny = b.y + b.vy * step;
      let best = Infinity,
        target = null;
      const sx = b.originX ?? b.x,
        sy = b.originY ?? b.y;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        let t = segmentHit(
          sx,
          sy,
          nx,
          ny,
          e.x,
          e.y,
          ARCHETYPES[e.style].radius,
        );
        if (t < best) {
          best = t;
          target = e;
        }
      }
      if (target) {
        if (bomb) this.explode(sx + (nx - sx) * best, sy + (ny - sy) * best, b);
        else this.damageEnemy(target, b.damage);
        return false;
      }
      delete b.originX;
      delete b.originY;
      if (bomb && Number.isFinite(b.remaining))
        b.remaining -= Math.hypot(nx - b.x, ny - b.y);
      b.x = nx;
      b.y = ny;
      b.ttl -= DT;
      const expired = b.ttl <= 0 || nx < 0 || nx > W || ny < 34 || ny > H;
      if (bomb && (expired || b.remaining <= 1e-6)) {
        this.explode(clamp(nx, 0, W), clamp(ny, 34, H), b);
        return false;
      }
      return !expired;
    });
    this.hostile = this.hostile.filter((b) => {
      let nx = b.x + b.vx * DT,
        ny = b.y + b.vy * DT;
      if (segmentHit(b.x, b.y, nx, ny, h.x, h.y, 13) !== Infinity) {
        this.hurt(9);
        return false;
      }
      b.x = nx;
      b.y = ny;
      b.ttl -= DT;
      return b.ttl > 0 && nx >= 0 && nx <= W && ny >= 34 && ny <= H;
    });
    this.enemies = this.enemies.filter((e) => e.hp > 0);
  }
}

class GameAudio {
  enabled = false;
  ctx = null;
  voices = new Set();

  unlock() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) throw Error("Web Audio unavailable");
    if (!this.ctx) {
      this.ctx = new Context();
      this.fx = this.ctx.createGain();
      this.fx.gain.value = 0.16;
      this.fx.connect(this.ctx.destination);
    }
    return this.ctx.resume();
  }

  stop() {
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
  }

  effect(key) {
    if (
      !this.enabled ||
      this.ctx?.state !== "running" ||
      this.voices.size >= 12
    )
      return;
    const { ctx } = this;
    const oscillator = ctx.createOscillator();
    const envelope = ctx.createGain();
    const start = ctx.currentTime;
    const frequency =
      {
        shot: 620,
        kill: 240,
        hurt: 100,
        win: 880,
        scatter: 410,
        heavy: 160,
        switch: 500,
        beam: 950,
        blast: 80,
      }[key] ?? 300;
    oscillator.type = key === "shot" ? "triangle" : "sine";
    oscillator.frequency.setValueAtTime(frequency, start);
    oscillator.frequency.exponentialRampToValueAtTime(
      frequency * 0.5,
      start + 0.09,
    );
    envelope.gain.setValueAtTime(0.4, start);
    envelope.gain.exponentialRampToValueAtTime(0.001, start + 0.1);
    oscillator.connect(envelope);
    envelope.connect(this.fx);
    this.voices.add(oscillator);
    oscillator.onended = () => {
      this.voices.delete(oscillator);
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start();
    oscillator.stop(start + 0.11);
  }
}

const audio = new GameAudio();

function showStatus(message) {
  $("status").hidden = !message;
  $("status").textContent = message;
}

async function toggleAudio() {
  audio.enabled = !audio.enabled;
  if (audio.enabled) {
    try {
      await audio.unlock();
    } catch {
      audio.enabled = false;
      showStatus("Sound is unavailable in this browser.");
    }
  } else audio.stop();
  for (const id of ["audioToggle", "mobileSound"])
    $(id).textContent = `Sound: ${audio.enabled ? "on" : "off"}`;
}

$("audioToggle").onclick = $("mobileSound").onclick = toggleAudio;

const SAVE_KEY = "scribblehero.arena.v1";
const UPGRADES = Object.freeze({
  power: { name: "Power core", description: "Blaster damage +0.5 per tier" },
  rapid: {
    name: "Rapid trigger",
    description: "Blaster firing interval −8% per tier",
  },
  boots: { name: "Light boots", description: "Movement speed +8% per tier" },
});
const UPGRADE_COST = [30, 60, 100],
  MAX_CREDITS = 1000000;
const ownsUpgrade = (id) => Object.prototype.hasOwnProperty.call(UPGRADES, id);
function emptyProgress() {
  return {
    version: 2,
    records: {},
    economy: {
      credits: 0,
      tiers: { power: 0, rapid: 0, boots: 0 },
      equipped: null,
    },
  };
}
function validateEconomy(e) {
  if (
    !e ||
    !Number.isSafeInteger(e.credits) ||
    e.credits < 0 ||
    e.credits > MAX_CREDITS ||
    !e.tiers ||
    Object.keys(e.tiers).length !== 3
  )
    throw Error("Invalid workshop data");
  const out = { credits: e.credits, tiers: {}, equipped: e.equipped };
  for (const id of Object.keys(UPGRADES)) {
    const tier = e.tiers[id];
    if (!Number.isInteger(tier) || tier < 0 || tier > 3)
      throw Error("Invalid upgrade tier");
    out.tiers[id] = tier;
  }
  if (
    out.equipped !== null &&
    (typeof out.equipped !== "string" ||
      !ownsUpgrade(out.equipped) ||
      !out.tiers[out.equipped])
  )
    throw Error("Invalid equipped upgrade");
  return out;
}
function getLoadout() {
  const e = progress.economy,
    id = e.equipped;
  return id ? { id, tier: e.tiers[id] } : null;
}
function buyUpgrade(id) {
  if (!ownsUpgrade(id)) return false;
  const e = progress.economy,
    t = e.tiers[id],
    cost = UPGRADE_COST[t];
  if (t >= 3 || e.credits < cost) return false;
  e.credits -= cost;
  e.tiers[id]++;
  persistProgress();
  return true;
}
function equipUpgrade(id) {
  const e = progress.economy;
  if (id !== null && (!ownsUpgrade(id) || !e.tiers[id])) return false;
  e.equipped = id;
  persistProgress();
  return true;
}
function refreshShop() {
  const e = progress.economy;
  $("shopBalance").textContent =
    `${e.credits} credits · ${e.equipped ? UPGRADES[e.equipped].name + " T" + e.tiers[e.equipped] + " equipped" : "No upgrade equipped"}`;
  const grid = $("shopGrid");
  grid.replaceChildren();
  for (const [id, u] of Object.entries(UPGRADES)) {
    const tier = e.tiers[id],
      card = document.createElement("article");
    card.className = "shopCard";
    const title = document.createElement("h3");
    title.textContent = u.name + " · T" + tier + "/3";
    const desc = document.createElement("p");
    desc.textContent = u.description;
    const buy = document.createElement("button");
    buy.id = "buy-" + id;
    buy.textContent =
      tier === 3 ? "Max tier" : `Upgrade · ${UPGRADE_COST[tier]} credits`;
    buy.disabled = tier === 3 || e.credits < UPGRADE_COST[tier];
    buy.onclick = () => {
      setPaused(true);
      $("shopStatus").textContent = buyUpgrade(id)
        ? "Upgrade purchased. Applies next run."
        : "Purchase unavailable.";
    };
    const equip = document.createElement("button");
    equip.id = "equip-" + id;
    equip.textContent = e.equipped === id ? "Unequip" : "Equip";
    equip.disabled = !tier;
    equip.onclick = () => {
      setPaused(true);
      equipUpgrade(e.equipped === id ? null : id);
      $("shopStatus").textContent = "Loadout updated. Applies next run.";
    };
    card.append(title, desc, buy, equip);
    grid.append(card);
  }
}

function validateProgress(data) {
  if (
    !data ||
    ![1, 2].includes(data.version) ||
    !data.records ||
    typeof data.records !== "object" ||
    Array.isArray(data.records)
  )
    throw Error("Unsupported save format");
  const clean = emptyProgress();
  for (const [id, r] of Object.entries(data.records)) {
    if (
      id !== "demo" ||
      !r ||
      !Number.isSafeInteger(r.clears) ||
      r.clears < 1 ||
      r.clears > 1000000 ||
      !Number.isSafeInteger(r.bestScore) ||
      r.bestScore < 0 ||
      r.bestScore > 1000000 ||
      !Number.isSafeInteger(r.bestMs) ||
      r.bestMs < 0 ||
      r.bestMs > 86400000
    )
      throw Error("Invalid progress record");
    clean.records[id] = {
      clears: r.clears,
      bestScore: r.bestScore,
      bestMs: r.bestMs,
    };
  }
  if (data.version === 2) clean.economy = validateEconomy(data.economy);
  return clean;
}
let progress = emptyProgress(),
  storageOK = true;
try {
  const saved = localStorage.getItem(SAVE_KEY);
  if (saved) progress = validateProgress(JSON.parse(saved));
} catch {
  storageOK = false;
}

function refreshProgress() {
  const demo = progress.records.demo;
  $("progressStatus").textContent = demo
    ? `Wave demo clears: ${demo.clears} · Best: ${demo.bestScore} KOs in ${(demo.bestMs / 1000).toFixed(1)}s`
    : "Wave demo clears: 0";
  $("saveStatus").textContent = storageOK
    ? "Progress is stored in this browser."
    : "Browser storage is unavailable. Create a backup to keep progress.";
  refreshShop();
}
function persistProgress() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(progress));
    storageOK = true;
  } catch {
    storageOK = false;
  }
  refreshProgress();
}
function recordClear(g) {
  const id = "demo";
  if (!g.campaign?.done || g.hero.hp <= 0 || g.savedClear) return false;
  g.savedClear = true;
  const old = progress.records[id],
    ms = Math.min(86400000, Math.max(0, Math.round(g.elapsed * 1000))),
    score = Math.min(1000000, Math.max(0, Math.round(g.score)));
  progress.records[id] = {
    clears: Math.min(1000000, (old?.clears || 0) + 1),
    bestScore: Math.max(old?.bestScore || 0, score),
    bestMs: Math.min(old?.bestMs ?? ms, ms),
  };
  if (id === "demo")
    progress.economy.credits = Math.min(
      MAX_CREDITS,
      progress.economy.credits + (old ? 15 : 60),
    );
  persistProgress();
  return true;
}

let activePlan = wavePlan,
  arena = new Arena(activePlan),
  keys = new Set(),
  aim = { x: 480, y: 100 },
  mouse = false;
let paused = true,
  acc = 0,
  last = 0,
  intervals = [],
  metricAt = 0;
refreshProgress();
$("shopPanel").addEventListener("toggle", () => {
  if ($("shopPanel").open) setPaused(true);
});
$("exportProgress").onclick = () => {
  $("progressBackup").value = JSON.stringify(progress, null, 2);
  $("progressBackup").focus();
  $("progressBackup").select();
  $("saveStatus").textContent = "Backup ready. Copy this text to a safe place.";
};
$("importProgress").onclick = () => {
  try {
    const text = $("progressBackup").value;
    if (text.length > 20000) throw Error("Backup too large");
    const restored = validateProgress(JSON.parse(text));
    arena = new Arena(activePlan);
    intervals = [];
    setPaused(true);
    progress = restored;
    persistProgress();
    $("saveStatus").textContent = storageOK
      ? "Backup restored."
      : "Backup restored for this session only.";
  } catch (e) {
    $("saveStatus").textContent = "Restore failed: " + e.message;
  }
};
$("resetProgress").onclick = () => {
  if (!confirm("Clear all demo records, credits and upgrades?")) return;
  arena = new Arena(activePlan);
  intervals = [];
  setPaused(true);
  progress = emptyProgress();
  $("progressBackup").value = "";
  persistProgress();
};

const touchDevice =
  matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
let touchEnabled = touchDevice,
  touchMove = { x: 0, y: 0 },
  touchAim = { x: 0, y: -1 },
  touchFire = false,
  touchPointers = { move: null, aim: null },
  touchMode = false;
function showTouch() {
  document.body.classList.toggle("touch-enabled", touchEnabled);
  $("touchHelp").hidden = !touchEnabled;
  $("touchToggle").textContent =
    "Touch controls: " + (touchEnabled ? "on" : "off");
}
showTouch();
function clearTouch() {
  touchMove = { x: 0, y: 0 };
  touchFire = false;
  for (const [kind, id] of Object.entries(touchPointers)) {
    touchPointers[kind] = null;
    const el = $(kind + "Stick");
    if (id !== null && el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
    el.style.setProperty("--dx", "0px");
    el.style.setProperty("--dy", "0px");
  }
}
function setPlayView(value) {
  document.body.classList.toggle("play-view", value);
  $("full").textContent = value
    ? "Exit play view"
    : touchEnabled
      ? "Play view"
      : "Fullscreen";
  if (!value) setPaused(true);
}
function updateStick(kind, e) {
  const el = $(kind + "Stick"),
    r = el.getBoundingClientRect(),
    radius = r.width * 0.36;
  let x = (e.clientX - r.left - r.width / 2) / radius,
    y = (e.clientY - r.top - r.height / 2) / radius,
    d = Math.hypot(x, y);
  if (d > 1) {
    x /= d;
    y /= d;
  }
  el.style.setProperty("--dx", x * radius + "px");
  el.style.setProperty("--dy", y * radius + "px");
  if (kind === "move") {
    touchMove = d > 0.12 ? { x, y } : { x: 0, y: 0 };
  } else {
    touchFire = d > 0.18;
    if (touchFire) {
      let n = Math.hypot(x, y);
      touchAim = { x: x / n, y: y / n };
    }
  }
}
for (const kind of ["move", "aim"]) {
  const el = $(kind + "Stick");
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (!active() || touchPointers[kind] !== null) return;
    touchMode = true;
    touchPointers[kind] = e.pointerId;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {}
    updateStick(kind, e);
  });
  el.addEventListener("pointermove", (e) => {
    if (touchPointers[kind] === e.pointerId) {
      e.preventDefault();
      updateStick(kind, e);
    }
  });
  const end = (e) => {
    if (touchPointers[kind] !== e.pointerId) return;
    touchPointers[kind] = null;
    el.style.setProperty("--dx", "0px");
    el.style.setProperty("--dy", "0px");
    if (kind === "move") touchMove = { x: 0, y: 0 };
    else touchFire = false;
  };
  for (const evt of ["pointerup", "pointercancel", "lostpointercapture"])
    el.addEventListener(evt, end);
}
$("sticks").addEventListener("contextmenu", (e) => e.preventDefault());
$("touchToggle").onclick = () => {
  touchEnabled = !touchEnabled;
  clearTouch();
  touchMode = false;
  showTouch();
  $("full").textContent = touchEnabled ? "Play view" : "Fullscreen";
};
if (touchEnabled) $("full").textContent = "Play view";
const finished = () => arena.hero.hp <= 0 || !!arena.campaign?.done;
const active = () => !paused && !finished();
function setPaused(value) {
  paused = value;
  acc = 0;
  if (value) {
    keys.clear();
    mouse = false;
    clearTouch();
  }
  $("play").textContent = value
    ? arena.elapsed
      ? "Resume"
      : activePlan
        ? "Play wave demo"
        : "Play arena"
    : "Pause";
  $("mobilePause").textContent = value ? "Resume" : "Pause";
  if (value) audio.stop();
}

function reset() {
  arena = new Arena(activePlan, getLoadout());
  intervals = [];
  keys.clear();
  mouse = false;
  clearTouch();
  setPaused(false);
  if (touchEnabled) setPlayView(true);
  else c.focus();
}
function move(e) {
  if (e.pointerType !== "mouse") return;
  touchMode = false;
  let r = c.getBoundingClientRect();
  aim = {
    x: clamp(((e.clientX - r.left) * W) / r.width, 0, W),
    y: clamp(((e.clientY - r.top) * H) / r.height, 0, H),
  };
}
const commands = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
  "KeyP",
  "Escape",
  "KeyR",
  "F11",
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "KeyQ",
  "KeyE",
]);
window.addEventListener("keydown", (e) => {
  if (
    !commands.has(e.code) ||
    ["INPUT", "SELECT", "BUTTON", "TEXTAREA"].includes(e.target.tagName)
  )
    return;
  e.preventDefault();
  if (e.repeat) return;
  if (e.code === "KeyP" || e.code === "Escape") {
    setPaused(!paused);
    return;
  }
  if (e.code === "KeyR") {
    reset();
    return;
  }
  if (e.code === "F11") {
    fullscreen();
    return;
  }
  if (
    ["Digit1", "Digit2", "Digit3", "Digit4", "KeyQ", "KeyE"].includes(e.code)
  ) {
    if (active())
      switchWeapon(
        e.code.startsWith("Digit") ? Number(e.code.slice(-1)) - 1 : null,
        e.code === "KeyQ" ? -1 : 1,
      );
    return;
  }
  if (!paused) keys.add(e.code);
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
c.addEventListener("pointermove", move);
c.addEventListener("pointerdown", (e) => {
  if (e.button === 0 && e.pointerType === "mouse") {
    c.focus();
    move(e);
    if (active()) mouse = true;
  }
});
window.addEventListener("pointerup", (e) => {
  if (e.pointerType === "mouse") mouse = false;
});
c.addEventListener("pointerleave", () => (mouse = false));
c.addEventListener("pointercancel", () => (mouse = false));
window.addEventListener("blur", () => setPaused(true));
document.addEventListener("visibilitychange", () => {
  if (document.hidden) setPaused(true);
});
function switchWeapon(index = null, dir = 1) {
  if (!active()) return;
  const changed =
    index === null ? arena.cycleWeapon(dir) : arena.selectWeapon(index);
  if (changed) audio.effect("switch");
}
$("mobileWeapon").onclick = () => switchWeapon();

function togglePlay() {
  if (finished() || !arena.elapsed) {
    reset();
    return;
  }
  setPaused(!paused);
  if (touchEnabled && !paused) setPlayView(true);
  else if (!touchEnabled) c.focus();
}

function selectMode(plan) {
  activePlan = plan;
  $("freeArena").hidden = !plan;
  $("demoCampaign").hidden = !!plan;
  reset();
}

$("play").onclick = $("mobilePause").onclick = togglePlay;
$("restart").onclick = $("mobileRestart").onclick = reset;
$("freeArena").onclick = () => selectMode(null);
$("demoCampaign").onclick = () => selectMode(wavePlan);
$("exitView").onclick = () => setPlayView(false);

async function fullscreen() {
  if (touchEnabled) {
    setPlayView(!document.body.classList.contains("play-view"));
    return;
  }
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $("screen").requestFullscreen();
    c.focus();
  } catch {
    showStatus("Fullscreen is unavailable in this browser.");
  }
}

$("full").onclick = fullscreen;
function disk(x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
function hudState(g) {
  return {
    hp: Math.max(0, Math.min(100, g.hero.hp)),
    score: g.score,
    weapon: WEAPONS[g.weapon].name,
    ammo: g.weapon === 0 ? "∞" : String(g.ammo[g.weapon]),
    mode: g.campaign
      ? `WAVE ${g.campaign.wave + 1}/${g.campaign.plan.waves.length}`
      : "ARENA",
    spawn: g.campaign ? `${g.campaign.spawned}/${g.campaign.plan.total}` : "",
  };
}
function drawHUD(g) {
  const h = hudState(g);
  ctx.save();
  ctx.fillStyle = "#111920";
  ctx.fillRect(0, 0, W, 34);
  ctx.font = "bold 17px system-ui";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#e4eee9";
  ctx.fillStyle = "#344650";
  ctx.fillRect(14, 8, 110, 18);
  ctx.fillStyle = "#79d9bb";
  ctx.fillRect(14, 8, (110 * h.hp) / 100, 18);
  ctx.fillStyle = "#e4eee9";
  ctx.fillText(`HP ${h.hp}`, 132, 17);
  ctx.fillText(`KOs ${h.score}`, 230, 17);
  ctx.textAlign = "center";
  ctx.fillText(h.mode + (h.spawn ? " · " + h.spawn : ""), W / 2, 17);
  ctx.textAlign = "right";
  ctx.fillText(`${h.weapon} · ${h.ammo}`, W - 14, 17);
  ctx.restore();
}

function render() {
  let g = arena,
    h = g.hero;
  ctx.fillStyle = "#19232c";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#2b3944";
  ctx.beginPath();
  for (let x = 0; x < W; x += 48) {
    ctx.moveTo(x, 34);
    ctx.lineTo(x, H);
  }
  for (let y = 34; y < H; y += 48) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();
  for (const e of g.enemies)
    disk(
      e.x,
      e.y,
      ARCHETYPES[e.style].radius - 3,
      ["#e87970", "#9baac0", "#c4a2e3"][e.style],
    );
  for (const p of g.pickups) {
    ctx.fillStyle = WEAPONS[p.weapon].color;
    ctx.fillRect(p.x - 8, p.y - 8, 16, 16);
    ctx.fillStyle = "#26323b";
    ctx.font = "bold 11px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(["", "S", "B", "L"][p.weapon], p.x, p.y + 4);
    ctx.textAlign = "left";
  }
  for (const b of g.bullets) {
    const gun = WEAPONS[b.weapon];
    disk(b.x, b.y, gun.radius, gun.color);
  }
  for (const e of g.effects) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, e.ttl / e.maxTTL);
    if (e.kind === "blast") {
      disk(e.x, e.y, e.radius, "#f4a66b44");
      ctx.strokeStyle = "#ffca88";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(
        e.x,
        e.y,
        e.radius * (1 - (0.65 * e.ttl) / e.maxTTL),
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    } else {
      ctx.lineCap = "round";
      ctx.strokeStyle = "#68bddd";
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.nx, e.ny);
      ctx.stroke();
      ctx.strokeStyle = "#e4faff";
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.restore();
  }
  for (const b of g.hostile) {
    disk(b.x, b.y, 5, "#ed8070");
    disk(b.x, b.y, 2, "#ffd6a2");
  }
  disk(h.x, h.y, 13, "#79d9bb");
  let dx = aim.x - h.x,
    dy = aim.y - h.y,
    n = Math.hypot(dx, dy) || 1;
  ctx.strokeStyle = "#79d9bb";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(h.x, h.y);
  ctx.lineTo(h.x + (dx / n) * 23, h.y + (dy / n) * 23);
  ctx.stroke();
  ctx.strokeStyle = "#e7f0ed";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(aim.x - 8, aim.y);
  ctx.lineTo(aim.x + 8, aim.y);
  ctx.moveTo(aim.x, aim.y - 8);
  ctx.lineTo(aim.x, aim.y + 8);
  ctx.stroke();
  drawHUD(g);
  if (paused || finished()) {
    ctx.fillStyle = "#10151bcc";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f2efe7";
    ctx.font = "bold 30px system-ui";
    ctx.fillText(
      g.campaign?.done
        ? "Waves cleared"
        : h.hp <= 0
          ? "Game over"
          : g.elapsed
            ? "Paused"
            : "Wave demo",
      W / 2,
      H / 2,
    );
    ctx.font = "16px system-ui";
    ctx.fillText(
      finished()
        ? touchEnabled
          ? "Tap Restart"
          : "Press R to restart"
        : touchEnabled
          ? "Tap Play or Resume"
          : g.elapsed
            ? "Press P to resume"
            : "Click Play to start",
      W / 2,
      H / 2 + 34,
    );
    ctx.textAlign = "left";
  }
}
function down(...codes) {
  return codes.some((k) => keys.has(k));
}
function p95(a) {
  let s = [...a].sort((x, y) => x - y);
  return s[Math.floor(0.95 * (s.length - 1))] || 0;
}
function loop(t) {
  let delta = last ? t - last : 0;
  last = t;
  if (active()) {
    acc += Math.min(delta / 1000, 0.25);
    while (acc >= DT) {
      let dx =
          Number(down("KeyD", "ArrowRight")) -
          Number(down("KeyA", "ArrowLeft")),
        dy =
          Number(down("KeyS", "ArrowDown")) - Number(down("KeyW", "ArrowUp")),
        fire = mouse || down("Space");
      if (touchMode) {
        if (touchMove.x || touchMove.y) {
          dx = touchMove.x;
          dy = touchMove.y;
        }
        aim = {
          x: arena.hero.x + touchAim.x * 140,
          y: arena.hero.y + touchAim.y * 140,
        };
        fire = fire || touchFire;
      }
      const beforeShots = arena.shots,
        beforeExplosions = arena.explosions,
        beforeScore = arena.score,
        beforeHP = arena.hero.hp,
        wasDone = !!arena.campaign?.done;
      arena.step(dx, dy, aim, fire);
      if (!wasDone && arena.campaign?.done) recordClear(arena);
      if (audio.enabled) {
        if (arena.shots > beforeShots)
          audio.effect(arena.lastShotAudio || "shot");
        if (arena.explosions > beforeExplosions) audio.effect("blast");
        if (arena.score > beforeScore) audio.effect("kill");
        if (arena.hero.hp < beforeHP) audio.effect("hurt");
        if (!wasDone && arena.campaign?.done) audio.effect("win");
      }
      acc -= DT;
    }
    if (finished()) {
      keys.clear();
      mouse = false;
      clearTouch();
      acc = 0;
    }
    if (delta > 0) {
      intervals.push(delta);
      if (intervals.length > 300) intervals.shift();
    }
  } else acc = 0;
  render();
  if (t - metricAt > 250) {
    metricAt = t;
    $("fps").textContent = intervals.length
      ? (
          (1000 * intervals.length) /
          intervals.reduce((a, b) => a + b, 0)
        ).toFixed(1)
      : "—";
    $("p95").textContent = intervals.length
      ? p95(intervals).toFixed(2) + " ms"
      : "—";
    $("count").textContent = arena.enemies.length;
    const hud = hudState(arena);
    $("touchReadout").textContent =
      `HP ${hud.hp} · KOs ${hud.score} · ${hud.weapon} ${hud.ammo} · ${hud.mode}`;
    $("miniStats").textContent =
      $("fps").textContent +
      " FPS" +
      (arena.campaign
        ? " · " +
          (arena.campaign.wave + 1) +
          "/" +
          arena.campaign.plan.waves.length
        : "");
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
